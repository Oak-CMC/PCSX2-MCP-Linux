// SPDX-License-Identifier: MIT
//
// Fake Breakpoints.h (see DebugInterface.h for the two API flavours).

#pragma once

#include "DebugInterface.h"

#include <string>
#include <vector>

struct BreakPointCond
{
	DebugInterface* debug = nullptr;
	PostfixExpression expression;
	std::string expressionString;
};

struct BreakPoint
{
	u32 addr = 0;
	bool enabled = false;
	bool temporary = false;
	bool stepping = false;
	bool hasCond = false;
	BreakPointCond cond;
	BreakPointCpu cpu = BREAKPOINT_EE;
	std::string description;
};

enum MemCheckCondition
{
	MEMCHECK_READ = 0x01,
	MEMCHECK_WRITE = 0x02,
	MEMCHECK_WRITE_ONCHANGE = 0x04,
	MEMCHECK_READWRITE = 0x03,
};

enum MemCheckResult
{
	MEMCHECK_IGNORE = 0x00,
#ifdef FAKE_ORIGINAL_API
	MEMCHECK_LOG = 0x01,
#endif
	MEMCHECK_BREAK = 0x02,
	MEMCHECK_BOTH = 0x03,
};

struct MemCheck
{
	u32 start = 0;
	u32 end = 0;
	bool hasCond = false;
	BreakPointCond cond;
	MemCheckCondition memCond = MEMCHECK_WRITE;
	MemCheckResult result = MEMCHECK_BREAK;
	BreakPointCpu cpu = BREAKPOINT_EE;
	std::string description;
#ifdef FAKE_ORIGINAL_API
	u32 numHits = 0;
#else
	u32 maxHits = 0;
	u32 hitsSinceEnabled = 0;
	u32 totalHits = 0;
	bool instrumentationEnabled = false;
	std::string logFormat;
	bool continueOnHit = false;
#endif
	u32 lastPC = 0;
	u32 lastAddr = 0;
	int lastSize = 0;
};

class CBreakPoints
{
public:
	static void AddBreakPoint(BreakPointCpu cpu, u32 addr, bool temp = false, bool enabled = true, bool stepping = false);
	static void RemoveBreakPoint(BreakPointCpu cpu, u32 addr);
	static void ClearAllBreakPoints();
	static void ChangeBreakPointAddCond(BreakPointCpu cpu, u32 addr, const BreakPointCond& cond);
	static void ChangeBreakPointDescription(BreakPointCpu cpu, u32 addr, const std::string& description);

	static void AddMemCheck(BreakPointCpu cpu, u32 start, u32 end, MemCheckCondition cond, MemCheckResult result);
	static void RemoveMemCheck(BreakPointCpu cpu, u32 start, u32 end);
	static void ChangeMemCheckAddCond(BreakPointCpu cpu, u32 start, u32 end, const BreakPointCond& cond);
	static void ChangeMemCheckDescription(BreakPointCpu cpu, u32 start, u32 end, const std::string& description);
#ifndef FAKE_ORIGINAL_API
	static void ChangeMemCheckInstrumentation(BreakPointCpu cpu, u32 start, u32 end, bool enabled, const std::string& logFormat, bool continueOnHit);
#endif
	static void ClearAllMemChecks();

	static void SetSkipFirst(BreakPointCpu cpu, u32 pc);

	static const std::vector<MemCheck> GetMemChecks(BreakPointCpu cpu);
	static const std::vector<BreakPoint> GetBreakpoints(BreakPointCpu cpu, bool includeTemp);
};
