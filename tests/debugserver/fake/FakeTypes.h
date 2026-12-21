// SPDX-License-Identifier: MIT
//
// Minimal stand-ins for the PCSX2 integer types used by DebugServer.cpp.
// Shared by the "original API" and "current API" fakes.

#pragma once

#include <cstdint>

typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef uint64_t u64;
typedef int8_t s8;
typedef int16_t s16;
typedef int32_t s32;
typedef int64_t s64;

union u128
{
	struct
	{
		u64 lo;
		u64 hi;
	};
	u64 _u64[2];
	u32 _u32[4];
	u16 _u16[8];
	u8 _u8[16];

	operator u32() const { return _u32[0]; }
	operator u16() const { return _u16[0]; }
	operator u8() const { return _u8[0]; }

	bool operator==(const u128& r) const { return lo == r.lo && hi == r.hi; }
	bool operator!=(const u128& r) const { return !(*this == r); }

	static u128 From64(u64 v)
	{
		u128 r;
		r.lo = v;
		r.hi = 0;
		return r;
	}
};
