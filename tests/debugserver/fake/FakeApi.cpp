// SPDX-License-Identifier: MIT
//
// Implements the fake PCSX2 API (either flavour) on top of FakeEmu.

#include "Breakpoints.h"
#include "DebugInterface.h"
#include "MipsStackWalk.h"

R5900DebugInterface r5900Debug;
R3000DebugInterface r3000Debug;

static FakeEmu::Cpu toFake(BreakPointCpu cpu)
{
	return cpu == BREAKPOINT_IOP ? FakeEmu::IOP : FakeEmu::EE;
}

void CBreakPoints::AddBreakPoint(BreakPointCpu cpu, u32 addr, bool temp, bool enabled, bool stepping)
{
	FakeEmu::AddBreakPoint(toFake(cpu), addr, temp, enabled, stepping);
}
void CBreakPoints::RemoveBreakPoint(BreakPointCpu cpu, u32 addr) { FakeEmu::RemoveBreakPoint(toFake(cpu), addr); }
void CBreakPoints::ClearAllBreakPoints() { FakeEmu::ClearAllBreakPoints(); }
void CBreakPoints::ChangeBreakPointAddCond(BreakPointCpu cpu, u32 addr, const BreakPointCond& cond)
{
	FakeEmu::SetBreakPointCondition(toFake(cpu), addr, cond.expressionString);
}
void CBreakPoints::ChangeBreakPointDescription(BreakPointCpu cpu, u32 addr, const std::string& description)
{
	FakeEmu::SetBreakPointDescription(toFake(cpu), addr, description);
}

void CBreakPoints::AddMemCheck(BreakPointCpu cpu, u32 start, u32 end, MemCheckCondition cond, MemCheckResult result)
{
	FakeEmu::AddMemCheck(toFake(cpu), start, end, cond, result);
}
void CBreakPoints::RemoveMemCheck(BreakPointCpu cpu, u32 start, u32 end) { FakeEmu::RemoveMemCheck(toFake(cpu), start, end); }
void CBreakPoints::ChangeMemCheckAddCond(BreakPointCpu cpu, u32 start, u32 end, const BreakPointCond& cond)
{
	FakeEmu::SetMemCheckCondition(toFake(cpu), start, end, cond.expressionString);
}
void CBreakPoints::ChangeMemCheckDescription(BreakPointCpu cpu, u32 start, u32 end, const std::string& description)
{
	FakeEmu::SetMemCheckDescription(toFake(cpu), start, end, description);
}
#ifndef FAKE_ORIGINAL_API
void CBreakPoints::ChangeMemCheckInstrumentation(BreakPointCpu cpu, u32 start, u32 end, bool enabled, const std::string& /*logFormat*/, bool continueOnHit)
{
	FakeEmu::SetMemCheckLogging(toFake(cpu), start, end, enabled, continueOnHit);
}
#endif
void CBreakPoints::ClearAllMemChecks() { FakeEmu::ClearAllMemChecks(); }
void CBreakPoints::SetSkipFirst(BreakPointCpu cpu, u32 pc) { FakeEmu::SetSkipFirst(toFake(cpu), pc); }

const std::vector<BreakPoint> CBreakPoints::GetBreakpoints(BreakPointCpu cpu, bool includeTemp)
{
	std::vector<BreakPoint> out;
	for (const auto& b : FakeEmu::GetBreakPoints(toFake(cpu), includeTemp))
	{
		BreakPoint bp;
		bp.addr = b.addr;
		bp.enabled = b.enabled;
		bp.temporary = b.temporary;
		bp.stepping = b.stepping;
		bp.hasCond = b.hasCond;
		bp.cond.expressionString = b.cond;
		bp.cpu = cpu;
		bp.description = b.description;
		out.push_back(bp);
	}
	return out;
}

const std::vector<MemCheck> CBreakPoints::GetMemChecks(BreakPointCpu cpu)
{
	std::vector<MemCheck> out;
	for (const auto& m : FakeEmu::GetMemChecks(toFake(cpu)))
	{
		MemCheck mc;
		mc.start = m.start;
		mc.end = m.end;
		mc.hasCond = m.hasCond;
		mc.cond.expressionString = m.cond;
		mc.memCond = static_cast<MemCheckCondition>(m.memCond);
		mc.result = static_cast<MemCheckResult>(m.result);
		mc.cpu = cpu;
		mc.description = m.description;
#ifdef FAKE_ORIGINAL_API
		mc.numHits = m.hits;
#else
		mc.totalHits = m.hits;
		mc.instrumentationEnabled = m.logHits;
		mc.continueOnHit = m.continueOnHit;
#endif
		mc.lastPC = m.lastPC;
		mc.lastAddr = m.lastAddr;
		out.push_back(mc);
	}
	return out;
}

static std::vector<MipsStackWalk::StackFrame> walk(DebugInterface* cpu, u32 pc, u32 ra, u32 sp, u32 threadEntry)
{
	std::vector<MipsStackWalk::StackFrame> out;
	for (const auto& f : FakeEmu::StackWalk(cpu->fakeCpu(), pc, ra, sp, threadEntry))
		out.push_back({f.entry, f.pc, f.sp, f.stackSize});
	return out;
}

#ifdef FAKE_ORIGINAL_API
// The stack-top argument was dropped upstream; the fake ignores it so both
// builds walk identical frames.
std::vector<MipsStackWalk::StackFrame> MipsStackWalk::Walk(DebugInterface* cpu, u32 pc, u32 ra, u32 sp, u32 threadEntry, u32 /*threadStackTop*/)
{
	return walk(cpu, pc, ra, sp, threadEntry);
}
#else
std::vector<MipsStackWalk::StackFrame> MipsStackWalk::Walk(DebugInterface* cpu, u32 pc, u32 ra, u32 sp, u32 threadEntry)
{
	return walk(cpu, pc, ra, sp, threadEntry);
}
#endif
