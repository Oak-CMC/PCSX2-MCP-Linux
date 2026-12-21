// SPDX-License-Identifier: MIT
//
// Fake MipsStackWalk.h (see DebugInterface.h for the two API flavours).

#pragma once

#include "FakeTypes.h"

#include <vector>

class DebugInterface;

namespace MipsStackWalk
{
	struct StackFrame
	{
		u32 entry;
		u32 pc;
		u32 sp;
		int stackSize;
	};

#ifdef FAKE_ORIGINAL_API
	std::vector<StackFrame> Walk(DebugInterface* cpu, u32 pc, u32 ra, u32 sp, u32 threadEntry, u32 threadStackTop);
#else
	std::vector<StackFrame> Walk(DebugInterface* cpu, u32 pc, u32 ra, u32 sp, u32 threadEntry);
#endif
} // namespace MipsStackWalk
