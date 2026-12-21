// SPDX-License-Identifier: MIT
//
// Fake DebugInterface.h used to compile DebugServer.cpp outside of PCSX2.
//
// Two API flavours are provided, mirroring real PCSX2 headers:
//   FAKE_ORIGINAL_API defined -> the PCSX2 API the original Windows
//                                DebugServer.cpp was written against
//                                (read8(addr, bool&), BiosThread::StackTop(), ...)
//   otherwise                 -> the current upstream PCSX2 API
//                                (Read8(addr, bool*), ...), used by the Linux port.

#pragma once

#include "FakeEmu.h"
#include "FakeTypes.h"

#include <memory>
#include <string>
#include <vector>

enum BreakPointCpu
{
	BREAKPOINT_EE = 0x01,
	BREAKPOINT_IOP = 0x02,
	BREAKPOINT_IOP_AND_EE = 0x03
};

// Fake PostfixExpression: just keeps the infix string around.
typedef std::string PostfixExpression;

enum class ThreadStatus
{
	THS_BAD = 0x00,
	THS_RUN = 0x01,
	THS_READY = 0x02,
	THS_WAIT = 0x04,
	THS_SUSPEND = 0x08,
	THS_WAIT_SUSPEND = 0x0C,
	THS_DORMANT = 0x10,
};

enum class WaitState
{
	NONE,
	WAKEUP_REQ,
	SEMA,
	SLEEP,
	DELAY,
	EVENTFLAG,
	MBOX,
	VPOOL,
	FIXPOOL,
};

class BiosThread
{
public:
	explicit BiosThread(const FakeEmu::Thread& t)
		: m_t(t)
	{
	}
	virtual ~BiosThread() = default;
	u32 TID() const { return m_t.tid; }
	u32 PC() const { return m_t.pc; }
	ThreadStatus Status() const { return static_cast<ThreadStatus>(m_t.status); }
	WaitState Wait() const { return static_cast<WaitState>(m_t.wait); }
	u32 EntryPoint() const { return m_t.entry; }
#ifdef FAKE_ORIGINAL_API
	u32 StackTop() const { return m_t.stackTop; }
#endif

private:
	FakeEmu::Thread m_t;
};

struct IopMod
{
	std::string name;
	u16 version;
	u32 text_addr = 0;
	u32 entry = 0;
	u32 gp = 0;
	u32 text_size = 0;
	u32 data_size = 0;
	u32 bss_size = 0;
};

class DebugInterface
{
public:
	explicit DebugInterface(FakeEmu::Cpu cpu)
		: m_cpu(cpu)
	{
	}
	virtual ~DebugInterface() = default;

	FakeEmu::Cpu fakeCpu() const { return m_cpu; }

	// Memory
#ifdef FAKE_ORIGINAL_API
	u32 read8(u32 address, bool& valid) { return FakeEmu::Read8(m_cpu, address, &valid); }
	u32 read32(u32 address, bool& valid) { return FakeEmu::Read32(m_cpu, address, &valid); }
	void write8(u32 address, u8 value) { FakeEmu::Write8(m_cpu, address, value); }
#else
	u8 Read8(u32 address, bool* valid = nullptr) { return FakeEmu::Read8(m_cpu, address, valid); }
	u32 Read32(u32 address, bool* valid = nullptr) { return FakeEmu::Read32(m_cpu, address, valid); }
	bool Write8(u32 address, u8 value) { return FakeEmu::Write8(m_cpu, address, value); }
#endif

	// Registers
	int getRegisterCategoryCount() { return FakeEmu::CategoryCount(m_cpu); }
	const char* getRegisterCategoryName(int cat) { return FakeEmu::CategoryName(m_cpu, cat); }
	int getRegisterSize(int cat) { return FakeEmu::RegisterSize(m_cpu, cat); }
	int getRegisterCount(int cat) { return FakeEmu::RegisterCount(m_cpu, cat); }
	const char* getRegisterName(int cat, int num) { return FakeEmu::RegisterName(m_cpu, cat, num); }
	u128 getRegister(int cat, int num) { return FakeEmu::GetRegister(m_cpu, cat, num); }
	std::string getRegisterString(int cat, int num) { return FakeEmu::RegisterString(m_cpu, cat, num); }
	u128 getHI() { return FakeEmu::GetHI(m_cpu); }
	u128 getLO() { return FakeEmu::GetLO(m_cpu); }
	u32 getPC() { return FakeEmu::GetPC(m_cpu); }
	void setPc(u32 newPc) { FakeEmu::SetPC(m_cpu, newPc); }
	void setRegister(int cat, int num, u128 newValue) { FakeEmu::SetRegister(m_cpu, cat, num, newValue); }

	std::string disasm(u32 address, bool simplify) { return FakeEmu::Disasm(m_cpu, address, simplify); }
	bool isValidAddress(u32 address) { return FakeEmu::IsValidAddress(m_cpu, address); }
	u32 getCycles() { return FakeEmu::GetCycles(m_cpu); }

	std::vector<std::unique_ptr<BiosThread>> GetThreadList() const
	{
		std::vector<std::unique_ptr<BiosThread>> out;
		for (const auto& t : FakeEmu::GetThreads(m_cpu))
			out.push_back(std::make_unique<BiosThread>(t));
		return out;
	}
	std::vector<IopMod> GetModuleList() const
	{
		std::vector<IopMod> out;
		for (const auto& m : FakeEmu::GetModules(m_cpu))
		{
			IopMod mod;
			mod.name = m.name;
			mod.version = m.version;
			out.push_back(mod);
		}
		return out;
	}

	bool isAlive() { return FakeEmu::IsAlive(); }
	bool isCpuPaused() { return FakeEmu::IsPaused(); }
	void pauseCpu() { FakeEmu::Pause(); }
	void resumeCpu() { FakeEmu::Resume(m_cpu); }

	bool evaluateExpression(const char* expression, u64& dest, std::string& error)
	{
		return FakeEmu::Evaluate(m_cpu, expression, dest, error);
	}
	bool initExpression(const char* exp, PostfixExpression& dest, std::string& error)
	{
		if (!FakeEmu::ValidateExpression(m_cpu, exp, error))
			return false;
		dest = exp;
		return true;
	}

private:
	FakeEmu::Cpu m_cpu;
};

class R5900DebugInterface : public DebugInterface
{
public:
	R5900DebugInterface()
		: DebugInterface(FakeEmu::EE)
	{
	}
};

class R3000DebugInterface : public DebugInterface
{
public:
	R3000DebugInterface()
		: DebugInterface(FakeEmu::IOP)
	{
	}
};
