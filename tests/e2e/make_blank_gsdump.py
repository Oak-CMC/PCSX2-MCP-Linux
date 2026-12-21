#!/usr/bin/env python3
"""Writes a blank, uncompressed PCSX2 GS dump (.gs).

PCSX2 can boot a GS dump without a BIOS (VMManager skips the BIOS check for
dump replays), which lets the end-to-end test start a real VM, and with it the
DebugServer, without any copyrighted data. The dump holds an all-zero GS state
(state version 9), zeroed privileged registers and a run of VSync packets.

Layout (pcsx2/GS/GSDump.h, GSDumpFile::ReadFile):
  u32 0xFFFFFFFF, u32 sizeof(GSDumpHeader), GSDumpHeader,
  state data [header.state_size], regs [8192], packets...
"""
import struct
import sys

STATE_VERSION = 9
STATE_SIZE = 8 * 1024 * 1024  # larger than GSState::GetSaveStateSize(9); only a minimum is checked


def main(path: str, vsyncs: int = 600) -> None:
    header = struct.pack('<9I', STATE_VERSION, STATE_SIZE, 0, 0, 0, 0, 0, 0, 0)
    with open(path, 'wb') as f:
        f.write(struct.pack('<II', 0xFFFFFFFF, len(header)))
        f.write(header)
        state = bytearray(STATE_SIZE)
        struct.pack_into('<I', state, 0, STATE_VERSION)
        f.write(state)
        f.write(bytes(8192))
        f.write(bytes([1, 0]) * vsyncs)  # VSync packets: id=1, field=0


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'blank.gs')
