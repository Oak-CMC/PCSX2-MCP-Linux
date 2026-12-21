// SPDX-License-Identifier: MIT
//
// FakeEmu: a tiny deterministic stand-in for the parts of PCSX2 that
// DebugServer.cpp talks to (CPU registers, memory, breakpoints, threads,
// modules, expression evaluation, disassembly and stack walking).
//
// Both the original Windows DebugServer.cpp (built against the PCSX2 API it was
// written for) and the Linux port (built against the current PCSX2 API) are
// compiled against thin adapters over this same fake, so every difference in
// their responses comes from the DebugServer code itself.

#pragma once

#include "FakeTypes.h"

#include <string>
#include <vector>

namespace FakeEmu
{
	enum Cpu
	{
		EE = 1,
		IOP = 2,
	};

	struct Bp
	{
		Cpu cpu;
		u32 addr = 0;
		bool enabled = false;
		bool temporary = false;
		bool stepping = false;
		bool hasCond = false;
		std::string cond;
		std::string description;
	};

	struct Mc
	{
		Cpu cpu;
		u32 start = 0;
		u32 end = 0;
		int memCond = 0;
		int result = 0;
		bool hasCond = false;
		std::string cond;
		std::string description;
		u32 hits = 0;
		u32 lastPC = 0;
		u32 lastAddr = 0;
		bool logHits = false;
		bool continueOnHit = false;
	};

	struct Thread
	{
		u32 tid;
		u32 pc;
		int status;
		int wait;
		u32 entry;
		u32 stackTop;
	};

	struct Module
	{
		std::string name;
		u16 version;
	};

	struct Frame
	{
		u32 entry;
		u32 pc;
		u32 sp;
		int stackSize;
	};

	// Registers
	int CategoryCount(Cpu cpu);
	const char* CategoryName(Cpu cpu, int cat);
	int RegisterSize(Cpu cpu, int cat);
	int RegisterCount(Cpu cpu, int cat);
	const char* RegisterName(Cpu cpu, int cat, int num);
	u128 GetRegister(Cpu cpu, int cat, int num);
	std::string RegisterString(Cpu cpu, int cat, int num);
	void SetRegister(Cpu cpu, int cat, int num, u128 value);
	u128 GetHI(Cpu cpu);
	u128 GetLO(Cpu cpu);
	u32 GetPC(Cpu cpu);
	void SetPC(Cpu cpu, u32 pc);
	u32 GetCycles(Cpu cpu);

	// Memory
	bool IsValidAddress(Cpu cpu, u32 addr);
	u8 Read8(Cpu cpu, u32 addr, bool* valid);
	u32 Read32(Cpu cpu, u32 addr, bool* valid);
	bool Write8(Cpu cpu, u32 addr, u8 value);

	// Disassembly / expressions
	std::string Disasm(Cpu cpu, u32 addr, bool simplify);
	bool Evaluate(Cpu cpu, const std::string& expr, u64& result, std::string& error);
	bool ValidateExpression(Cpu cpu, const std::string& expr, std::string& error);

	// Execution
	bool IsAlive();
	bool IsPaused();
	void Pause();
	void Resume(Cpu cpu);

	// Breakpoints and memchecks
	void AddBreakPoint(Cpu cpu, u32 addr, bool temp, bool enabled, bool stepping);
	void RemoveBreakPoint(Cpu cpu, u32 addr);
	void SetBreakPointCondition(Cpu cpu, u32 addr, const std::string& cond);
	void SetBreakPointDescription(Cpu cpu, u32 addr, const std::string& desc);
	void ClearAllBreakPoints();
	std::vector<Bp> GetBreakPoints(Cpu cpu, bool includeTemp);

	void AddMemCheck(Cpu cpu, u32 start, u32 end, int cond, int result);
	void RemoveMemCheck(Cpu cpu, u32 start, u32 end);
	void SetMemCheckCondition(Cpu cpu, u32 start, u32 end, const std::string& cond);
	void SetMemCheckDescription(Cpu cpu, u32 start, u32 end, const std::string& desc);
	void SetMemCheckLogging(Cpu cpu, u32 start, u32 end, bool log, bool continueOnHit);
	void ClearAllMemChecks();
	std::vector<Mc> GetMemChecks(Cpu cpu);

	void SetSkipFirst(Cpu cpu, u32 pc);

	// BIOS data
	std::vector<Thread> GetThreads(Cpu cpu);
	std::vector<Module> GetModules(Cpu cpu);
	std::vector<Frame> StackWalk(Cpu cpu, u32 pc, u32 ra, u32 sp, u32 threadEntry);
} // namespace FakeEmu
