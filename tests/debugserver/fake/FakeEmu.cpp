// SPDX-License-Identifier: MIT

#include "FakeEmu.h"

#include <algorithm>
#include <cctype>
#include <cstdio>
#include <cstring>
#include <mutex>

namespace FakeEmu
{
	namespace
	{
		std::recursive_mutex g_lock;
		using Lock = std::lock_guard<std::recursive_mutex>;

		const char* const kGprNames[32] = {
			"zero", "at", "v0", "v1", "a0", "a1", "a2", "a3",
			"t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7",
			"s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7",
			"t8", "t9", "k0", "k1", "gp", "sp", "fp", "ra"};

		struct Category
		{
			const char* name;
			int size;
			int count;
		};

		const Category kEeCats[] = {
			{"GPR", 128, 32},
			{"CP0", 32, 32},
			{"FPR", 32, 32},
			{"FCR", 32, 32},
			{"VU0F", 128, 32},
			{"VU0I", 32, 32},
			{"GSPRIV", 64, 9},
		};
		const Category kIopCats[] = {
			{"GPR", 32, 32},
		};

		struct Machine
		{
			std::vector<u8> mem;
			u128 regs[7][32] = {};
			u128 hi = {};
			u128 lo = {};
			u32 pc = 0;
			u64 cycles = 0;
			u32 skipFirst = 0;
			bool branchPending = false; // next instruction is a branch delay slot
			u32 branchTarget = 0;
			char names[7][32][16] = {};
		};

		bool g_paused = true;
		std::vector<Bp> g_bps;
		std::vector<Mc> g_mcs;

		void put32(Machine& m, u32 addr, u32 v)
		{
			std::memcpy(&m.mem[addr], &v, 4);
		}

		u128 make128(u32 a, u32 b, u32 c, u32 d)
		{
			u128 r;
			r._u32[0] = a;
			r._u32[1] = b;
			r._u32[2] = c;
			r._u32[3] = d;
			return r;
		}

		void initMachine(Machine& m, Cpu cpu)
		{
			const bool ee = (cpu == EE);
			m.mem.assign(ee ? 0x02000000u : 0x00200000u, 0);
			const int cats = ee ? 7 : 1;
			for (int c = 0; c < cats; c++)
			{
				const Category& cat = ee ? kEeCats[c] : kIopCats[c];
				for (int r = 0; r < cat.count; r++)
				{
					if (c == 0)
						std::snprintf(m.names[c][r], sizeof(m.names[c][r]), "%s", kGprNames[r]);
					else
						std::snprintf(m.names[c][r], sizeof(m.names[c][r]), "%s%d", cat.name, r);

					const u32 seed = (ee ? 0x1000u : 0x2000u) * (u32)(c + 1) + (u32)r;
					if (c == 0 && r == 0)
						m.regs[c][r] = make128(0, 0, 0, 0);
					else if (cat.size == 128)
						m.regs[c][r] = make128(seed, seed ^ 0xA5A5A5A5u, ~seed, seed << 4);
					else if (cat.size == 64)
						m.regs[c][r] = make128(seed, seed ^ 0x5A5A5A5Au, 0, 0);
					else
						m.regs[c][r] = make128(seed, 0, 0, 0);
				}
			}

			// A tiny program: main calls a leaf function that stores a value.
			const u32 base = ee ? 0x00100000u : 0x00010000u;
			const u32 func = base + 0x100;
			put32(m, base + 0x00, 0x24040010);                              // addiu a0, zero, 0x10
			put32(m, base + 0x04, 0x0C000000 | ((func >> 2) & 0x03FFFFFF)); // jal func
			put32(m, base + 0x08, 0x00000000);                              // nop
			put32(m, base + 0x0C, 0x24050020);                              // addiu a1, zero, 0x20
			put32(m, base + 0x10, 0x3C031234);                              // lui v1, 0x1234
			put32(m, base + 0x14, 0x8C022000);                              // lw v0, 0x2000(zero)
			put32(m, base + 0x18, 0x00000000);                              // nop
			put32(m, base + 0x1C, 0x00000000);                              // nop
			put32(m, func + 0x00, 0x24820005);                              // addiu v0, a0, 5
			put32(m, func + 0x04, 0xAC022000);                              // sw v0, 0x2000(zero)
			put32(m, func + 0x08, 0x03E00008);                              // jr ra
			put32(m, func + 0x0C, 0x00000000);                              // nop

			const char* hello = ee ? "Hello from the Emotion Engine!" : "Hello from the IOP";
			std::memcpy(&m.mem[ee ? 0x00180000 : 0x00018000], hello, std::strlen(hello) + 1);
			for (u32 i = 0; i < 64; i++)
				m.mem[(ee ? 0x00180100 : 0x00018100) + i] = (u8)(i * 7 + 3);

			m.regs[0][28] = make128(ee ? 0x00300000u : 0x00030000u, 0, 0, 0); // gp
			m.regs[0][29] = make128(ee ? 0x01FFFF00u : 0x001FFF00u, 0, 0, 0); // sp
			m.regs[0][31] = make128(base + 0x0C, 0, 0, 0);                   // ra
			m.hi = make128(0xDEADBEEF, 0x01234567, 0x89ABCDEF, 0x0BADF00D);
			m.lo = make128(0xCAFEBABE, 0x76543210, 0xFEDCBA98, 0x00C0FFEE);
			m.pc = base;
			m.cycles = ee ? 123456789u : 4567u;
		}

		Machine& machine(Cpu cpu)
		{
			static Machine ee, iop;
			static bool init = false;
			if (!init)
			{
				initMachine(ee, EE);
				initMachine(iop, IOP);
				init = true;
			}
			return cpu == IOP ? iop : ee;
		}

		const Category* categories(Cpu cpu, int& count)
		{
			if (cpu == IOP)
			{
				count = 1;
				return kIopCats;
			}
			count = 7;
			return kEeCats;
		}

		bool validCat(Cpu cpu, int cat, int num)
		{
			int count;
			const Category* cats = categories(cpu, count);
			return cat >= 0 && cat < count && num >= 0 && num < cats[cat].count;
		}

		u32 gpr(Machine& m, int r) { return m.regs[0][r]._u32[0]; }
		void setGpr(Machine& m, int r, u32 v)
		{
			if (r != 0)
				m.regs[0][r] = make128(v, 0, 0, 0);
		}

		// ----- expression evaluation (recursive descent) -----
		struct Parser
		{
			Cpu cpu;
			const std::string& s;
			size_t i = 0;
			std::string error;

			Parser(Cpu c, const std::string& str)
				: cpu(c)
				, s(str)
			{
			}

			void ws()
			{
				while (i < s.size() && std::isspace((unsigned char)s[i]))
					i++;
			}
			bool eat(const char* tok)
			{
				ws();
				const size_t n = std::strlen(tok);
				if (s.compare(i, n, tok) == 0)
				{
					i += n;
					return true;
				}
				return false;
			}
			bool fail(const std::string& e)
			{
				if (error.empty())
					error = e;
				return false;
			}

			bool primary(u64& v)
			{
				ws();
				if (i >= s.size())
					return fail("Unexpected end of expression");
				if (eat("("))
				{
					if (!expr(v))
						return false;
					if (!eat(")"))
						return fail("Closing parenthesis missing");
					return true;
				}
				if (eat("["))
				{
					u64 addr;
					if (!expr(addr))
						return false;
					if (!eat("]"))
						return fail("Closing bracket missing");
					bool valid = true;
					v = Read32(cpu, (u32)addr, &valid);
					if (!valid)
						return fail("Invalid memory access");
					return true;
				}
				if (std::isdigit((unsigned char)s[i]))
				{
					size_t start = i;
					int base = 10;
					if (s[i] == '0' && i + 1 < s.size() && (s[i + 1] == 'x' || s[i + 1] == 'X'))
					{
						base = 16;
						i += 2;
						start = i;
					}
					while (i < s.size() && std::isxdigit((unsigned char)s[i]))
						i++;
					v = std::strtoull(s.substr(start, i - start).c_str(), nullptr, base);
					return true;
				}
				if (std::isalpha((unsigned char)s[i]) || s[i] == '_')
				{
					const size_t start = i;
					while (i < s.size() && (std::isalnum((unsigned char)s[i]) || s[i] == '_'))
						i++;
					const std::string name = s.substr(start, i - start);
					Machine& m = machine(cpu);
					if (name == "pc")
					{
						v = m.pc;
						return true;
					}
					if (name == "hi")
					{
						v = m.hi.lo;
						return true;
					}
					if (name == "lo")
					{
						v = m.lo.lo;
						return true;
					}
					for (int r = 0; r < 32; r++)
					{
						if (name == kGprNames[r])
						{
							v = m.regs[0][r].lo;
							return true;
						}
					}
					return fail("Invalid symbol \"" + name + "\"");
				}
				return fail(std::string("Invalid character '") + s[i] + "'");
			}

			bool unary(u64& v)
			{
				if (eat("-"))
				{
					if (!unary(v))
						return false;
					v = (u64)(-(s64)v);
					return true;
				}
				if (eat("~"))
				{
					if (!unary(v))
						return false;
					v = ~v;
					return true;
				}
				if (eat("!"))
				{
					if (!unary(v))
						return false;
					v = !v;
					return true;
				}
				return primary(v);
			}

			bool mul(u64& v)
			{
				if (!unary(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("*")) { if (!unary(r)) return false; v *= r; }
					else if (eat("/")) { if (!unary(r)) return false; if (r == 0) return fail("Division by zero"); v /= r; }
					else if (eat("%")) { if (!unary(r)) return false; if (r == 0) return fail("Modulo by zero"); v %= r; }
					else return true;
				}
			}
			bool add(u64& v)
			{
				if (!mul(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("+")) { if (!mul(r)) return false; v += r; }
					else if (eat("-")) { if (!mul(r)) return false; v -= r; }
					else return true;
				}
			}
			bool shift(u64& v)
			{
				if (!add(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("<<")) { if (!add(r)) return false; v <<= (r & 63); }
					else if (eat(">>")) { if (!add(r)) return false; v >>= (r & 63); }
					else return true;
				}
			}
			bool rel(u64& v)
			{
				if (!shift(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("<=")) { if (!shift(r)) return false; v = v <= r; }
					else if (eat(">=")) { if (!shift(r)) return false; v = v >= r; }
					else if (eat("<")) { if (!shift(r)) return false; v = v < r; }
					else if (eat(">")) { if (!shift(r)) return false; v = v > r; }
					else return true;
				}
			}
			bool eq(u64& v)
			{
				if (!rel(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("==")) { if (!rel(r)) return false; v = v == r; }
					else if (eat("!=")) { if (!rel(r)) return false; v = v != r; }
					else return true;
				}
			}
			bool bitand_(u64& v)
			{
				if (!eq(v))
					return false;
				for (;;)
				{
					ws();
					if (s.compare(i, 2, "&&") == 0)
						return true;
					u64 r;
					if (eat("&")) { if (!eq(r)) return false; v &= r; }
					else return true;
				}
			}
			bool bitxor_(u64& v)
			{
				if (!bitand_(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("^")) { if (!bitand_(r)) return false; v ^= r; }
					else return true;
				}
			}
			bool bitor_(u64& v)
			{
				if (!bitxor_(v))
					return false;
				for (;;)
				{
					ws();
					if (s.compare(i, 2, "||") == 0)
						return true;
					u64 r;
					if (eat("|")) { if (!bitxor_(r)) return false; v |= r; }
					else return true;
				}
			}
			bool land(u64& v)
			{
				if (!bitor_(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("&&")) { if (!bitor_(r)) return false; v = v && r; }
					else return true;
				}
			}
			bool expr(u64& v)
			{
				if (!land(v))
					return false;
				for (;;)
				{
					u64 r;
					if (eat("||")) { if (!land(r)) return false; v = v || r; }
					else return true;
				}
			}
			bool parse(u64& v)
			{
				if (!expr(v))
					return false;
				ws();
				if (i != s.size())
					return fail("Unexpected token at position " + std::to_string(i));
				return true;
			}
		};

		bool checkCond(Cpu cpu, const std::string& cond)
		{
			if (cond.empty())
				return true;
			u64 v = 0;
			std::string err;
			Parser p(cpu, cond);
			return p.parse(v) && v != 0;
		}

		void memAccess(Cpu cpu, u32 addr, u32 size, bool write, u32 pc)
		{
			for (auto& mc : g_mcs)
			{
				if (mc.cpu != cpu)
					continue;
				if (!(addr < mc.end && mc.start < addr + size))
					continue;
				const int mask = write ? 0x02 : 0x01;
				if (!(mc.memCond & mask))
					continue;
				if (mc.hasCond && !checkCond(cpu, mc.cond))
					continue;
				mc.hits++;
				mc.lastPC = pc;
				mc.lastAddr = addr;
			}
		}

		// Executes one instruction (with MIPS branch delay slots) and advances pc.
		void execute(Cpu cpu, Machine& m)
		{
			const bool inDelaySlot = m.branchPending;
			const u32 delayTarget = m.branchTarget;
			m.branchPending = false;
			auto jumpTo = [&](u32 target) {
				m.branchPending = true;
				m.branchTarget = target;
			};
			bool valid = true;
			const u32 pc = m.pc;
			const u32 op = Read32(cpu, pc, &valid);
			const u32 opc = op >> 26;
			const int rs = (op >> 21) & 31;
			const int rt = (op >> 16) & 31;
			const int rd = (op >> 11) & 31;
			const s32 imm = (s16)(op & 0xFFFF);
			u32 next = pc + 4;
			switch (opc)
			{
				case 0x00:
					if ((op & 63) == 8) // jr
						jumpTo(gpr(m, rs));
					else if ((op & 63) == 9) // jalr
					{
						jumpTo(gpr(m, rs));
						setGpr(m, rd, pc + 8);
					}
					break;
				case 0x02: // j
					jumpTo((pc & 0xF0000000u) | ((op & 0x03FFFFFF) << 2));
					break;
				case 0x03: // jal
					setGpr(m, 31, pc + 8);
					jumpTo((pc & 0xF0000000u) | ((op & 0x03FFFFFF) << 2));
					break;
				case 0x09: // addiu
					setGpr(m, rt, gpr(m, rs) + (u32)imm);
					break;
				case 0x0F: // lui
					setGpr(m, rt, (op & 0xFFFF) << 16);
					break;
				case 0x23: // lw
				{
					const u32 addr = gpr(m, rs) + (u32)imm;
					memAccess(cpu, addr, 4, false, pc);
					bool ok = true;
					setGpr(m, rt, Read32(cpu, addr, &ok));
					break;
				}
				case 0x2B: // sw
				{
					const u32 addr = gpr(m, rs) + (u32)imm;
					memAccess(cpu, addr, 4, true, pc);
					const u32 v = gpr(m, rt);
					for (int b = 0; b < 4; b++)
						Write8(cpu, addr + b, (u8)(v >> (8 * b)));
					break;
				}
				default:
					break;
			}
			m.pc = inDelaySlot ? delayTarget : next;
			m.cycles += 1;
		}
	} // namespace

	// ----- registers -----
	int CategoryCount(Cpu cpu)
	{
		int count;
		categories(cpu, count);
		return count;
	}
	const char* CategoryName(Cpu cpu, int cat)
	{
		int count;
		const Category* cats = categories(cpu, count);
		return (cat >= 0 && cat < count) ? cats[cat].name : "";
	}
	int RegisterSize(Cpu cpu, int cat)
	{
		int count;
		const Category* cats = categories(cpu, count);
		return (cat >= 0 && cat < count) ? cats[cat].size : 0;
	}
	int RegisterCount(Cpu cpu, int cat)
	{
		int count;
		const Category* cats = categories(cpu, count);
		return (cat >= 0 && cat < count) ? cats[cat].count : 0;
	}
	const char* RegisterName(Cpu cpu, int cat, int num)
	{
		Lock l(g_lock);
		if (!validCat(cpu, cat, num))
			return "";
		return machine(cpu).names[cat][num];
	}
	u128 GetRegister(Cpu cpu, int cat, int num)
	{
		Lock l(g_lock);
		if (!validCat(cpu, cat, num))
			return make128(0, 0, 0, 0);
		return machine(cpu).regs[cat][num];
	}
	std::string RegisterString(Cpu cpu, int cat, int num)
	{
		const u128 v = GetRegister(cpu, cat, num);
		const int size = RegisterSize(cpu, cat);
		char buf[64];
		if (size == 128)
			std::snprintf(buf, sizeof(buf), "%08X %08X %08X %08X", v._u32[3], v._u32[2], v._u32[1], v._u32[0]);
		else if (size == 64)
			std::snprintf(buf, sizeof(buf), "%08X%08X", v._u32[1], v._u32[0]);
		else if (cpu == EE && cat == 2) // FPR shown as float
		{
			float f;
			std::memcpy(&f, &v._u32[0], 4);
			std::snprintf(buf, sizeof(buf), "%f", (double)f);
		}
		else
			std::snprintf(buf, sizeof(buf), "%08X", v._u32[0]);
		return buf;
	}
	void SetRegister(Cpu cpu, int cat, int num, u128 value)
	{
		Lock l(g_lock);
		if (!validCat(cpu, cat, num))
			return;
		if (cat == 0 && num == 0)
			return; // $zero is hardwired
		if (RegisterSize(cpu, cat) == 32)
			value = make128(value._u32[0], 0, 0, 0);
		else if (RegisterSize(cpu, cat) == 64)
			value = make128(value._u32[0], value._u32[1], 0, 0);
		machine(cpu).regs[cat][num] = value;
	}
	u128 GetHI(Cpu cpu) { Lock l(g_lock); return machine(cpu).hi; }
	u128 GetLO(Cpu cpu) { Lock l(g_lock); return machine(cpu).lo; }
	u32 GetPC(Cpu cpu) { Lock l(g_lock); return machine(cpu).pc; }
	void SetPC(Cpu cpu, u32 pc)
	{
		Lock l(g_lock);
		machine(cpu).pc = pc;
		machine(cpu).branchPending = false;
	}
	u32 GetCycles(Cpu cpu) { Lock l(g_lock); return (u32)machine(cpu).cycles; }

	// ----- memory -----
	static bool translate(Cpu cpu, u32 addr, u32& phys)
	{
		if (cpu == EE)
		{
			// kuseg / kseg0 / kseg1 mirrors of 32 MB RDRAM
			u32 a = addr;
			if (a >= 0x80000000u && a < 0xC0000000u)
				a &= 0x1FFFFFFFu;
			else if (a >= 0x20000000u && a < 0x40000000u)
				a -= 0x20000000u;
			if (a < 0x02000000u)
			{
				phys = a;
				return true;
			}
			return false;
		}
		u32 a = addr & 0x1FFFFFFFu;
		if (a < 0x00200000u)
		{
			phys = a;
			return true;
		}
		return false;
	}

	bool IsValidAddress(Cpu cpu, u32 addr)
	{
		u32 p;
		return translate(cpu, addr, p);
	}
	u8 Read8(Cpu cpu, u32 addr, bool* valid)
	{
		Lock l(g_lock);
		u32 p;
		if (!translate(cpu, addr, p))
		{
			if (valid)
				*valid = false;
			return 0;
		}
		if (valid)
			*valid = true;
		return machine(cpu).mem[p];
	}
	u32 Read32(Cpu cpu, u32 addr, bool* valid)
	{
		Lock l(g_lock);
		u32 p;
		if ((addr & 3) != 0 || !translate(cpu, addr, p))
		{
			if (valid)
				*valid = false;
			return 0;
		}
		if (valid)
			*valid = true;
		u32 v;
		std::memcpy(&v, &machine(cpu).mem[p], 4);
		return v;
	}
	bool Write8(Cpu cpu, u32 addr, u8 value)
	{
		Lock l(g_lock);
		u32 p;
		if (!translate(cpu, addr, p))
			return false;
		machine(cpu).mem[p] = value;
		return true;
	}

	// ----- disassembly -----
	std::string Disasm(Cpu cpu, u32 addr, bool simplify)
	{
		bool valid = true;
		const u32 op = Read32(cpu, addr, &valid);
		char buf[96];
		if (!valid)
			return "(invalid)";
		const u32 opc = op >> 26;
		const int rs = (op >> 21) & 31;
		const int rt = (op >> 16) & 31;
		const int rd = (op >> 11) & 31;
		const s32 imm = (s16)(op & 0xFFFF);
		if (op == 0)
			return "nop";
		switch (opc)
		{
			case 0x00:
				if ((op & 63) == 8)
					std::snprintf(buf, sizeof(buf), "jr\t%s", kGprNames[rs]);
				else if ((op & 63) == 9)
					std::snprintf(buf, sizeof(buf), "jalr\t%s,%s", kGprNames[rd], kGprNames[rs]);
				else
					std::snprintf(buf, sizeof(buf), "special\t0x%08x", op);
				break;
			case 0x02:
				std::snprintf(buf, sizeof(buf), "j\t0x%08x", (addr & 0xF0000000u) | ((op & 0x03FFFFFF) << 2));
				break;
			case 0x03:
				std::snprintf(buf, sizeof(buf), "jal\t0x%08x", (addr & 0xF0000000u) | ((op & 0x03FFFFFF) << 2));
				break;
			case 0x09:
				if (simplify && rs == 0)
					std::snprintf(buf, sizeof(buf), "li\t%s,0x%x", kGprNames[rt], (u32)imm);
				else
					std::snprintf(buf, sizeof(buf), "addiu\t%s,%s,0x%x", kGprNames[rt], kGprNames[rs], (u32)imm);
				break;
			case 0x0F:
				std::snprintf(buf, sizeof(buf), "lui\t%s,0x%x", kGprNames[rt], op & 0xFFFF);
				break;
			case 0x23:
				std::snprintf(buf, sizeof(buf), "lw\t%s,0x%x(%s)", kGprNames[rt], (u32)imm & 0xFFFF, kGprNames[rs]);
				break;
			case 0x2B:
				std::snprintf(buf, sizeof(buf), "sw\t%s,0x%x(%s)", kGprNames[rt], (u32)imm & 0xFFFF, kGprNames[rs]);
				break;
			default:
				std::snprintf(buf, sizeof(buf), ".word\t0x%08x", op);
				break;
		}
		if (cpu == IOP)
			return std::string(buf) + " ; iop";
		return buf;
	}

	bool Evaluate(Cpu cpu, const std::string& expr, u64& result, std::string& error)
	{
		Lock l(g_lock);
		Parser p(cpu, expr);
		u64 v = 0;
		if (!p.parse(v))
		{
			error = p.error;
			return false;
		}
		result = v;
		return true;
	}

	bool ValidateExpression(Cpu cpu, const std::string& expr, std::string& error)
	{
		u64 dummy;
		return Evaluate(cpu, expr, dummy, error);
	}

	// ----- execution -----
	bool IsAlive() { return true; }
	bool IsPaused() { Lock l(g_lock); return g_paused; }
	void Pause() { Lock l(g_lock); g_paused = true; }

	void Resume(Cpu cpu)
	{
		// Runs the fake CPU synchronously until it reaches an enabled breakpoint
		// (honouring conditions and the skip-first address), or for at most
		// 4096 instructions. If no breakpoint was hit the "emulator" is left
		// running (unpaused).
		Lock l(g_lock);
		Machine& m = machine(cpu);
		g_paused = false;
		const u32 skip = m.skipFirst;
		m.skipFirst = 0;
		for (int i = 0; i < 4096; i++)
		{
			const u32 pc = m.pc;
			if (!(i == 0 && skip == pc))
			{
				auto it = std::find_if(g_bps.begin(), g_bps.end(), [&](const Bp& b) { return b.cpu == cpu && b.addr == pc && b.enabled; });
				if (it != g_bps.end() && (!it->hasCond || checkCond(cpu, it->cond)))
				{
					if (it->temporary)
						g_bps.erase(it);
					g_paused = true;
					return;
				}
			}
			execute(cpu, m);
		}
	}

	// ----- breakpoints -----
	void AddBreakPoint(Cpu cpu, u32 addr, bool temp, bool enabled, bool stepping)
	{
		Lock l(g_lock);
		for (auto& b : g_bps)
		{
			if (b.cpu == cpu && b.addr == addr)
			{
				// Same semantics as PCSX2: re-adding enables an existing breakpoint,
				// and a permanent breakpoint wins over a temporary one.
				if (!temp)
					b.temporary = false;
				b.enabled = b.enabled || enabled;
				return;
			}
		}
		Bp b;
		b.cpu = cpu;
		b.addr = addr;
		b.temporary = temp;
		b.enabled = enabled;
		b.stepping = stepping;
		g_bps.push_back(b);
	}
	void RemoveBreakPoint(Cpu cpu, u32 addr)
	{
		Lock l(g_lock);
		g_bps.erase(std::remove_if(g_bps.begin(), g_bps.end(), [&](const Bp& b) { return b.cpu == cpu && b.addr == addr; }), g_bps.end());
	}
	void SetBreakPointCondition(Cpu cpu, u32 addr, const std::string& cond)
	{
		Lock l(g_lock);
		for (auto& b : g_bps)
			if (b.cpu == cpu && b.addr == addr && !b.temporary)
			{
				b.hasCond = true;
				b.cond = cond;
			}
	}
	void SetBreakPointDescription(Cpu cpu, u32 addr, const std::string& desc)
	{
		Lock l(g_lock);
		for (auto& b : g_bps)
			if (b.cpu == cpu && b.addr == addr)
				b.description = desc;
	}
	void ClearAllBreakPoints()
	{
		Lock l(g_lock);
		g_bps.clear();
	}
	std::vector<Bp> GetBreakPoints(Cpu cpu, bool includeTemp)
	{
		Lock l(g_lock);
		// Mirrors upstream PCSX2: with includeTemp=true every breakpoint of
		// every CPU is returned (CBreakPoints::GetBreakpoints quirk).
		if (includeTemp)
			return g_bps;
		std::vector<Bp> out;
		for (const auto& b : g_bps)
			if (b.cpu == cpu && !b.temporary)
				out.push_back(b);
		return out;
	}

	// ----- memchecks -----
	static Mc* findMc(Cpu cpu, u32 start, u32 end)
	{
		for (auto& m : g_mcs)
			if (m.cpu == cpu && m.start == start && m.end == end)
				return &m;
		return nullptr;
	}
	void AddMemCheck(Cpu cpu, u32 start, u32 end, int cond, int result)
	{
		Lock l(g_lock);
		if (Mc* m = findMc(cpu, start, end))
		{
			m->memCond = cond;
			m->result = result;
			return;
		}
		Mc m;
		m.cpu = cpu;
		m.start = start;
		m.end = end;
		m.memCond = cond;
		m.result = result;
		g_mcs.push_back(m);
	}
	void RemoveMemCheck(Cpu cpu, u32 start, u32 end)
	{
		Lock l(g_lock);
		g_mcs.erase(std::remove_if(g_mcs.begin(), g_mcs.end(), [&](const Mc& m) { return m.cpu == cpu && m.start == start && m.end == end; }), g_mcs.end());
	}
	void SetMemCheckCondition(Cpu cpu, u32 start, u32 end, const std::string& cond)
	{
		Lock l(g_lock);
		if (Mc* m = findMc(cpu, start, end))
		{
			m->hasCond = true;
			m->cond = cond;
		}
	}
	void SetMemCheckDescription(Cpu cpu, u32 start, u32 end, const std::string& desc)
	{
		Lock l(g_lock);
		if (Mc* m = findMc(cpu, start, end))
			m->description = desc;
	}
	void SetMemCheckLogging(Cpu cpu, u32 start, u32 end, bool log, bool continueOnHit)
	{
		Lock l(g_lock);
		if (Mc* m = findMc(cpu, start, end))
		{
			m->logHits = log;
			m->continueOnHit = continueOnHit;
		}
	}
	void ClearAllMemChecks()
	{
		Lock l(g_lock);
		g_mcs.clear();
	}
	std::vector<Mc> GetMemChecks(Cpu cpu)
	{
		Lock l(g_lock);
		std::vector<Mc> out;
		for (const auto& m : g_mcs)
			if (m.cpu == cpu)
				out.push_back(m);
		return out;
	}

	void SetSkipFirst(Cpu cpu, u32 pc)
	{
		Lock l(g_lock);
		machine(cpu).skipFirst = pc;
	}

	// ----- BIOS data -----
	std::vector<Thread> GetThreads(Cpu cpu)
	{
		Lock l(g_lock);
		const u32 pc = machine(cpu).pc;
		if (cpu == EE)
		{
			return {
				{1, pc, 0x01, 0, 0x00100000u, 0x01FFFF00u},          // running
				{2, 0x00104000u, 0x04, 1, 0x00104000u, 0x01F00000u}, // waiting (sleep)
				{3, 0x00105000u, 0x10, 0, 0x00105000u, 0x01E00000u}, // dormant
			};
		}
		return {
			{16, pc, 0x01, 0, 0x00010000u, 0x001FFF00u},
			{17, 0x00012000u, 0x04, 2, 0x00012000u, 0x001F0000u},
		};
	}

	std::vector<Module> GetModules(Cpu cpu)
	{
		if (cpu == EE)
			return {};
		return {
			{"sysmem", 0x0101},
			{"loadcore", 0x0102},
			{"sio2man", 0x0201},
			{"padman", 0x0203},
		};
	}

	std::vector<Frame> StackWalk(Cpu cpu, u32 pc, u32 ra, u32 sp, u32 threadEntry)
	{
		std::vector<Frame> frames;
		frames.push_back({threadEntry ? threadEntry : (pc & ~0xFFu), pc, sp, 0x30});
		u32 curRa = ra;
		u32 curSp = sp + 0x30;
		for (int depth = 0; depth < 40 && curRa != 0 && IsValidAddress(cpu, curRa); depth++)
		{
			frames.push_back({curRa & ~0xFFu, curRa, curSp, 0x40});
			curSp += 0x40;
			// Pretend each caller was called from 0x10 bytes past its own entry,
			// stopping after a few synthetic levels.
			curRa = (depth < 2) ? ((curRa & ~0xFFu) + 0x200u + (u32)depth * 0x100u) : 0;
		}
		return frames;
	}
} // namespace FakeEmu
