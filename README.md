
# PCSX2-MCP
<p align="center">
<img width="500" height="500" alt="PCSX2-MCP" src="https://github.com/user-attachments/assets/e35e394e-87f0-4ce5-ab14-e4fdcfa079ca" />
</p>

##  A PCSX2 modification and MCP server

> **Control a PS2 emulator from your AI coding assistant.**
> Set breakpoints, read registers, disassemble MIPS, inspect memory — all via MCP tools.

```
┌─────────────┐    stdio (MCP)    ┌─────────────────────┐    TCP:21512    ┌─────────────────┐
│ AI Assistant │ ◄──────────────► │  pcsx2-mcp-server   │ ◄────────────► │  PCSX2 Emulator │
│ (Antigravity │                  │  (Node.js bridge)    │                │  + DebugServer   │
│  Claude etc) │                  │                      │ ◄────────────► │  + Pine IPC      │
└─────────────┘                  └─────────────────────┘    TCP:28011    └─────────────────┘
```

---

## 🐧 Linux x64

This fork ports PCSX2-MCP to Linux. Same 30 tools, same DebugServer protocol, and
the same tool output as the Windows version (checked by the test suite, see
[Tests](#tests-linux)).

### Quick start (release bundle)

1. Download `PCSX2-MCP-linux-x64.tar.xz` from the release and extract it.
2. Run `./setup-mcp.sh`. It checks Node.js (18+) and registers the `pcsx2` MCP server
   with Claude Code (`claude mcp add`), Gemini CLI, Antigravity and Claude Desktop when it finds them,
   and prints a VS Code snippet.
3. Run `./run-pcsx2.sh` (or `./run-pcsx2.sh /path/to/game.iso`), boot a game, then ask your
   assistant: *"Connect to PCSX2 and show me the thread list"*.

The terminal shows `[DebugServer] Listening on 127.0.0.1:21512` once a game has booted.
For the Pine tools (game info, save states) enable **Settings → Advanced → Enable PINE**.

The bundle ships the PCSX2 AppImage itself; `run-pcsx2.sh` only starts it and downloads nothing.
The AppImage is not in this git repository (build it with `scripts/package-linux.sh`). It is
PCSX2 (commit in `source/PCSX2-SOURCE.txt`) built with Qt 6.12.1. It needs glibc 2.38 or newer (Ubuntu 24.04+, Debian 13+, Fedora 39+, Arch, ...).

### First-time setup (step by step)

These steps start from a clean Linux x64 machine. Commands are for Ubuntu 24.04. Other distros need glibc 2.38 or newer; replace `apt` with your package manager.

#### 1. Install the system packages
```bash
sudo apt update
sudo apt install -y nodejs npm git xz-utils libfuse2t64 libegl1 libgl1 libxkbcommon-x11-0 libxcb-cursor0
node --version   # must be v18 or newer
```

#### 2. Install an AI client (Claude Code)
```bash
curl -fsSL https://claude.ai/install.sh | bash
claude            # log in once, then exit with /exit
```

#### 3. Get the bundle
Download `PCSX2-MCP-linux-x64.tar.xz` from the release, then:
```bash
mkdir -p ~/pcsx2-mcp && cd ~/pcsx2-mcp
tar -xJf ~/Downloads/PCSX2-MCP-linux-x64.tar.xz
cd PCSX2-MCP-linux-x64
```

#### 4. Register the MCP server
```bash
./setup-mcp.sh
claude mcp list     # should show: pcsx2 ... ✓ Connected
```

#### 5. First PCSX2 launch
```bash
./run-pcsx2.sh
```
- The setup wizard runs once. Point it to a BIOS dumped from your own PS2. PCSX2 can't run games without one.
- Add your games folder.
- Optional, for the game info and save state tools: Settings → Advanced → Enable PINE (slot 28011).

#### 6. Debug a game
1. Boot a game in PCSX2. The terminal prints `[DebugServer] Listening on 127.0.0.1:21512`.
2. In another terminal, run `claude`.
3. Ask: `Connect to PCSX2 and show me the thread list`.

#### 7. Optional: run the test suite (from a clone)
The release bundle does not include the test suite; it only has the end-to-end smoke test
(see below). To run the differential tests, use a clone of this repository:
```bash
sudo apt install -y cmake ninja-build g++
git clone https://github.com/Oak-CMC/PCSX2-MCP-Linux
cd PCSX2-MCP-Linux/pcsx2-mcp-server
npm install --include=dev   # dev dependencies are needed, otherwise tsc is missing
npm test                    # builds the test servers, then runs every suite
```

#### Troubleshooting
| Symptom | Fix |
|---|---|
| `pcsx2_connect`: DebugServer refused | A game must be running; the server starts on boot. Check that port 21512 is free. |
| Pine ❌ | Enable PINE in Settings → Advanced. The socket is `$XDG_RUNTIME_DIR/pcsx2.sock` (usually `/run/user/<uid>/pcsx2.sock`). The MCP server also looks there when its client starts it without `XDG_RUNTIME_DIR`; for any other location set `PCSX2_PINE_SOCKET=<path>` in the MCP config's `env`. |
| AppImage won't start (FUSE) | Install `libfuse2t64`, or run `APPIMAGE_EXTRACT_AND_RUN=1 ./run-pcsx2.sh`. |
| `GLIBC_2.38 not found` | The distro is too old. Use Ubuntu 24.04+, Fedora 39+ or Arch. |
| Tools missing in Claude | Run `claude mcp list`, re-run `./setup-mcp.sh`, then restart `claude`. |

Optional check, with no BIOS needed: `sudo apt install -y xvfb python3 && tests/run-e2e.sh ./run-pcsx2.sh` should end with `E2E OK`.

### What is different on Linux

| | Windows (original) | Linux (this port) |
|---|---|---|
| DebugServer | `pcsx2-plugin/DebugServer.cpp`, older PCSX2 API | `pcsx2-plugin/linux/DebugServer.cpp`, current PCSX2 API, POSIX sockets (`poll`, `MSG_NOSIGNAL`, joinable server thread) |
| Pine IPC | TCP `127.0.0.1:28011` | Unix socket `$XDG_RUNTIME_DIR/pcsx2.sock` (what PCSX2 uses on Linux) |
| PS2Recomp root | `E:\...` | `$PS2RECOMP_ROOT`, default `~/PS2Recomp` |
| Setup | `setup-mcp.bat` | `setup-mcp.sh` |

Environment variables:

| Variable | Effect |
|---|---|
| `PCSX2_DEBUG_SERVER_PORT` | DebugServer port in PCSX2 and default `debug_port` in the MCP server (21512) |
| `PCSX2_DEBUG_SERVER=0` | Don't start the DebugServer |
| `PCSX2_PINE_SOCKET` | Explicit Pine socket path |
| `PCSX2_PINE_TRANSPORT=tcp` | Use Pine over TCP instead of the Unix socket |
| `PS2RECOMP_ROOT` | PS2Recomp checkout used by the `ps2recomp_*` tools |

Port notes (behaviour kept identical to the original on purpose):
- Current PCSX2 removed `MEMCHECK_LOG`. Watchpoints with `action: "log"` now use PCSX2's
  "log when hit + continue" instrumentation, and `"both"` logs and breaks.
- `list_breakpoints` returns the breakpoints of both CPUs, because PCSX2's
  `CBreakPoints::GetBreakpoints(cpu, true)` does.
- `pcsx2_connect` prints `PC=0x0x...` (the original adds a second `0x`).

### Building from source on Linux

Prerequisites: clang, lld, CMake 3.22+, Ninja, curl and python3
(Ubuntu: `sudo apt install clang lld cmake ninja-build curl python3`). The build script checks
for them before it starts. If a configure step fails (for example because lld was missing),
delete the build directory with `rm -rf <pcsx2>/build` before running the script again, because
CMake caches the failed compiler check.

```bash
# Upstream PCSX2; the build script applies pcsx2-plugin/linux/pcsx2-debugserver.patch
# (DebugServer + VMManager hooks + core_test tests). The patch targets PCSX2 commit ff51412.
git clone https://github.com/PCSX2/pcsx2 && git -C pcsx2 checkout ff51412

scripts/build-pcsx2-linux.sh pcsx2 ~/pcsx2-deps     # applies the patch, deps from conda-forge, then PCSX2 + core_test
scripts/package-linux.sh pcsx2 ~/pcsx2-deps release # AppImage + MCP server -> release/PCSX2-MCP-linux-x64.tar.xz

cd pcsx2-mcp-server && npm ci && npm run build      # MCP server only
```

The source build (`pcsx2/build/bin/pcsx2-qt`) uses the libraries in the deps folder
(`~/pcsx2-deps/lib` above, or `~/.cache/pcsx2-mcp/deps/lib` by default). The build script
links that folder into the binary's search path, so it runs as is; keep the folder in place.
A build made before this was added fails with an error such as
`libkddockwidgets-qt6.so.3: cannot open shared object file`. Re-run the build script to relink
it, or start it with the deps on the library path:

```bash
LD_LIBRARY_PATH=~/pcsx2-deps/lib pcsx2/build/bin/pcsx2-qt
LD_LIBRARY_PATH=~/pcsx2-deps/lib tests/e2e/run-e2e.sh pcsx2/build/bin/pcsx2-qt
```

<a id="tests-linux"></a>
### Tests

Run from a clone of this repository (the release bundle does not include these tests).
They need Node.js 18+, CMake, Ninja and g++:

```bash
sudo apt install -y cmake ninja-build g++
cd pcsx2-mcp-server
npm install --include=dev   # otherwise tsc is missing
npm test                    # builds the test servers, then runs every suite
```

- **DebugServer differential test** (`test/debugserver-diff.test.mjs`): the original
  `pcsx2-plugin/DebugServer.cpp`, unmodified, and the Linux port are both compiled against
  the same deterministic fake emulator (`tests/debugserver/fake`). About 170 stateful
  requests covering all commands (registers, memory, disassembly, expressions, breakpoints,
  watchpoints, stepping, threads, modules, backtraces, errors) must get byte-identical replies.
  Also checks line framing, 64 KiB replies and clients that hang up early.
- **MCP differential test** (`test/mcp-diff.test.mjs`): the original MCP server
  (`test/reference/original`, unmodified) with the original DebugServer and Pine over TCP,
  against the Linux MCP server with the Linux DebugServer and Pine over a Unix socket.
  All 30 tools and both resources must return identical text.
- **Pine socket tests** (`test/pine-socket.test.mjs`).
- **PCSX2 unit tests**: `core_test --gtest_filter='DebugServer*'`, in a PCSX2 built with
  `pcsx2-plugin/linux/pcsx2-debugserver.patch` (`scripts/build-pcsx2-linux.sh`), runs
  the DebugServer against the real PCSX2 debug interfaces, breakpoints, expression parser and
  disassembler.
- **End-to-end** (`tests/e2e/run-e2e.sh <pcsx2-qt or AppImage>`): boots the real PCSX2 under
  Xvfb on a blank GS dump (no BIOS needed), enables Pine, and drives it through the MCP server.

---

## ⚠️ Repository vs Release — Read This First

> **This git repo does NOT contain the full PCSX2 source code.**
> We only provide the source of our modifications to avoid wasting storage uploading 1 GB of upstream code.

| | This Git Repo | GitHub Release (zip) |
|---|---|---|
| **Purpose** | Source code only | Ready-to-run package |
| **PCSX2 binaries** | ❌ Not included | ✅ Pre-built `pcsx2-qt.exe` + all DLLs |
| **PCSX2 full source** | ❌ Not included (see [upstream](https://github.com/PCSX2/pcsx2)) | ❌ Not included |
| **DebugServer patch** | ✅ `pcsx2-plugin/DebugServer.cpp` + `.h` | ✅ Included (already compiled in) |
| **MCP server source** | ✅ `pcsx2-mcp-server/src/` | ✅ Pre-built `dist/` + `node_modules/` |
| **Setup script** | ✅ `setup-mcp.bat` | ✅ Included |

**Want to just USE it?** → Download the **[latest Release](../../releases)** zip. Everything is pre-built.

**Want to modify or rebuild?** → Clone this repo, then follow [Building from Source](#building-from-source) below.

---

## Quick Start (3 steps)

### 1. Download

Grab the latest release from [GitHub Releases](../../releases) — extract the zip anywhere.

### 2. Setup

Run `setup-mcp.bat` — it checks Node.js and writes the MCP config for you.

> **Requires [Node.js](https://nodejs.org/) ≥ 18.** The setup script will tell you if it's missing.

### 3. Use

1. Launch `pcsx2-qt.exe` from the extracted folder
2. Load a PS2 game (ISO or disc)
3. Restart your AI assistant (Antigravity / Claude Desktop)
4. Ask: *"Connect to PCSX2 and show me the thread list"*

That's it! Your AI assistant now has **30 debugging tools** for PS2.

---

## Manual MCP Configuration

If `setup-mcp.bat` doesn't work or you want to configure manually:

<details>
<summary><b>Antigravity / Gemini</b></summary>

Edit `~/.gemini/antigravity/mcp_config.json`:

```json
{
  "mcpServers": {
    "pcsx2": {
      "command": "node",
      "args": ["<path-to-extracted>/pcsx2-mcp-server/dist/index.js"],
      "disabled": false
    }
  }
}
```
</details>

<details>
<summary><b>Claude Desktop</b></summary>

Edit `%APPDATA%\Claude\claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "pcsx2": {
      "command": "node",
      "args": ["<path-to-extracted>/pcsx2-mcp-server/dist/index.js"]
    }
  }
}
```
</details>

<details>
<summary><b>VS Code (Copilot / Continue.dev)</b></summary>

Create `.vscode/mcp.json` in your project:

```json
{
  "servers": {
    "pcsx2": {
      "command": "node",
      "args": ["<path-to-extracted>/pcsx2-mcp-server/dist/index.js"]
    }
  }
}
```
</details>

---

## What's Inside

### DebugServer (built into PCSX2)

A custom TCP server injected into PCSX2 that listens on **port 21512**. When the emulator starts, you'll see:

```
[DebugServer] Listening on 127.0.0.1:21512
```

### MCP Server (Node.js bridge)

Translates MCP tool calls into DebugServer TCP commands. Also supports **Pine IPC** (port 28011) as fallback for basic memory R/W and save states.

---

## All 30 Tools

### Connection & Status
| Tool | Description |
|---|---|
| `pcsx2_connect` | Connect to PCSX2 (auto-detects DebugServer or Pine) |
| `pcsx2_status` | Connection type + emulator status |

### Memory
| Tool | Description |
|---|---|
| `pcsx2_read_memory` | Read N bytes as hex dump |
| `pcsx2_write_memory` | Write hex data to address |
| `pcsx2_read_string` | Read null-terminated string |
| `pcsx2_find_pattern` | Search for hex pattern (`??` wildcards) |
| `pcsx2_memory_diff` | Snapshot + diff memory regions |

### Registers
| Tool | Description |
|---|---|
| `pcsx2_read_registers` | All 7 categories (GPR, CP0, FPU, VU…), full 128-bit |
| `pcsx2_write_register` | Write register by category + index |

### Disassembly
| Tool | Description |
|---|---|
| `pcsx2_disassemble` | Native MIPS disassembly at address |
| `pcsx2_evaluate` | Evaluate expressions: `v0 + 0x100`, `gp - 4` |

### Breakpoints & Watchpoints
| Tool | Description |
|---|---|
| `pcsx2_set_breakpoint` | Set BP with optional condition + description |
| `pcsx2_remove_breakpoint` | Remove by address |
| `pcsx2_list_breakpoints` | List all with condition/status |
| `pcsx2_set_watchpoint` | Watch read/write/access/onChange |
| `pcsx2_remove_watchpoint` | Remove watchpoint |
| `pcsx2_list_watchpoints` | List with hit counts |
| `pcsx2_clear_all_breakpoints` | Remove ALL breakpoints + watchpoints |

### Execution Control
| Tool | Description |
|---|---|
| `pcsx2_step` | Step one instruction |
| `pcsx2_step_over` | Step over JAL/JALR calls |
| `pcsx2_continue` | Resume execution |
| `pcsx2_pause` | Halt emulator |

### System
| Tool | Description |
|---|---|
| `pcsx2_get_threads` | List EE/IOP BIOS threads |
| `pcsx2_get_modules` | List loaded IOP modules |
| `pcsx2_get_backtrace` | Call stack walk — entry points, PCs, stack pointers, frame sizes |
| `pcsx2_game_info` | Game title/ID/version (Pine) |
| `pcsx2_save_state` | Save state to slot 0-9 (Pine) |
| `pcsx2_load_state` | Load state from slot (Pine) |

### PS2Recomp Integration
| Tool | Description |
|---|---|
| `ps2recomp_lookup_function` | Search overrides by address or name |
| `ps2recomp_list_overrides` | List all function overrides |

---

## Example Workflows

### Reverse engineering a function
```
> "Connect to PCSX2"
> "Disassemble 40 instructions at 0x001000E0"
> "Set breakpoint at 0x001000E0 with condition v0 == 5"
> "Continue and wait for breakpoint"
> "Read registers"
> "Read 256 bytes at the address in a0"
```

### Finding a memory value with diffing
```
> "Take a memory snapshot of 0x200000, size 4096"
  (do something in the game)
> "Diff the snapshot to find changes"
```

### Debugging a crash with call stack
```
> "Pause the emulator"
> "Get the backtrace"
> "Disassemble the function at entry 0x00125bf4"
> "Read registers to see what went wrong"
```

### Comparing with PS2Recomp
```
> "Look up function at 0x0072e5c0 in PS2Recomp"
> "Set breakpoint at 0x0072e5c0 in PCSX2"
> "Step through and compare register values"
```

---

## Architecture

### Git Repository
```
PCSX2-MCP/                       ← source code only, lightweight
├── pcsx2-plugin/
│   ├── DebugServer.cpp          ← our custom patch for PCSX2 (this is the only PCSX2 modification)
│   ├── DebugServer.h
│   └── linux/                   ← Linux port: DebugServer.{h,cpp} + pcsx2-debugserver.patch
├── tests/
│   ├── debugserver/             ← fake emulator + CMake harness for the differential test
│   └── e2e/                     ← end-to-end test against a real PCSX2 build
├── scripts/                     ← build-pcsx2-linux.sh, package-linux.sh
├── setup-mcp.sh / run-pcsx2.sh  ← Linux setup and launcher
├── pcsx2-mcp-server/
│   ├── src/index.ts             ← MCP server source (TypeScript)
│   ├── src/debug-server-client.ts
│   ├── src/pine-client.ts
│   ├── package.json
│   └── tsconfig.json
├── README.md
├── setup-mcp.bat
└── package-release.ps1
```

### GitHub Release (zip)
```
PCSX2-MCP-v1.0.0-win64/          ← ready to run, everything pre-built
├── pcsx2-qt.exe                 ← PCSX2 with DebugServer already compiled in
├── *.dll                        ← Qt + runtime dependencies
├── platforms/                   ← Qt platform plugins
├── resources/                   ← PCSX2 shaders, GameDB, etc
├── pcsx2-mcp-server/
│   ├── dist/index.js            ← compiled MCP server
│   └── node_modules/            ← pre-installed dependencies
├── source/
│   ├── DebugServer.cpp          ← patch source (GPL compliance)
│   └── DebugServer.h
├── setup-mcp.bat
└── README.md
```

---

## Building from Source

<details>
<summary>Only needed if you want to modify PCSX2 or the MCP server</summary>

### Prerequisites

| Component | Requires |
|---|---|
| **PCSX2** | Git, CMake ≥ 3.22, Ninja, MSVC (Visual Studio 2022), Qt 6 |
| **MCP Server** | [Node.js](https://nodejs.org/) ≥ 18 (includes npm) |

> All MCP server dependencies (`@modelcontextprotocol/sdk`, `zod`, `typescript`) are declared in `package.json` and installed automatically by `npm install`. You do **not** need to install them manually.

### PCSX2

```powershell
# 1. Clone the upstream PCSX2 source (we don't include it in this repo to save space)
git clone https://github.com/PCSX2/pcsx2.git pcsx2-src
cd pcsx2-src

# 2. Copy our DebugServer patch into the PCSX2 source tree
cp ../pcsx2-plugin/DebugServer.cpp pcsx2/DebugTools/
cp ../pcsx2-plugin/DebugServer.h pcsx2/DebugTools/

# 3. Add to CMakeLists.txt (in pcsx2/DebugTools/)
# Add DebugServer.cpp and DebugServer.h to the source list

# 4. Build with CMake + Ninja + MSVC
cmake -G Ninja -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --target pcsx2-qt
```

### MCP Server

```bash
cd pcsx2-mcp-server

# Install all dependencies (MCP SDK, Zod, TypeScript, etc.)
npm install

# Compile TypeScript → dist/index.js
npm run build
```

</details>

---

## Troubleshooting

| Issue | Fix |
|---|---|
| "No Qt platform plugin" | Make sure `platforms/qwindows.dll` exists next to `pcsx2-qt.exe` |
| DebugServer not listening | Check PCSX2 console for `[DebugServer] Listening on 127.0.0.1:21512` |
| "No connection" from tools | Call `pcsx2_connect` first |
| Pine tools fail | Enable Pine IPC: PCSX2 Settings → Advanced → Enable Pine IPC |
| Breakpoints don't trigger | Game must be running (not in BIOS/menu) |

---

## License

- **PCSX2**: GPL-3.0 (same as [upstream](https://github.com/PCSX2/pcsx2))
- **DebugServer plugin**: GPL-3.0 (derivative work)
- **MCP Server**: MIT

The GitHub Release includes a pre-built PCSX2 binary (GPL-3.0). Full source for our modifications is provided in `pcsx2-plugin/` (this repo) and also bundled in the release zip under `source/`. The unmodified PCSX2 source is available at [github.com/PCSX2/pcsx2](https://github.com/PCSX2/pcsx2).
