// Differential test of the whole stack, tool by tool:
//
//   original stack: original MCP server (test/reference/original, unmodified)
//                   + original DebugServer.cpp (ds_original)
//                   + Pine over TCP (what PCSX2 does on Windows)
//   Linux stack:    this MCP server (dist/index.js)
//                   + Linux DebugServer port (ds_linux)
//                   + Pine over the Unix socket (what PCSX2 does on Linux)
//
// The same scripted MCP sessions run against each stack, one stack at a time
// on the same port numbers, and every tool result (text and isError flag)
// must be identical. The only allowed difference is the OS error text when the
// Pine endpoint does not exist (ECONNREFUSED 127.0.0.1:<port> on TCP vs
// ENOENT <socket path> on a Unix socket), which is checked explicitly.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { DS_LINUX, DS_ORIGINAL, MCP_LINUX, MCP_ORIGINAL, freePort, requireBuilt, startDebugServer } from './helpers.mjs';
import { FakePine } from './fake-pine.mjs';

let tmp;
let recompRoot;
let runtimeDir;

function makeRecompFixture(root) {
  const over = path.join(root, 'ps2xRuntime', 'src', 'lib', 'overrides');
  fs.mkdirSync(over, { recursive: true });
  fs.writeFileSync(path.join(over, 'func_0x0072e5c0.cpp'), '// override\nRECOMP_FUNC sceCdRead(uint8_t* rdram) {}\n');
  fs.writeFileSync(path.join(over, 'func_0x00100100.cpp'), 'RECOMP_FUNC leafFunction(uint8_t* rdram) {}\n');
  fs.writeFileSync(path.join(over, 'helpers.cpp'), '// no RECOMP_FUNC here\n');
  fs.writeFileSync(path.join(over, 'notes.txt'), 'ignored\n');
  const cfg = path.join(root, 'configs', 'nested');
  fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(path.join(root, 'configs', 'game.toml'), '[functions]\nsceCdRead = 0x0072e5c0\nleafFunction = 0x00100100\nskip = ["0x00200000"]\n');
  fs.writeFileSync(path.join(cfg, 'extra.toml'), '# extra\nstub = "0x0072E5C0"\n');
}

// ---- scripted sessions -------------------------------------------------------

/** Session 1: tools before connecting, then the full tool set over DebugServer + Pine. */
function fullSession(dsPort, pinePort) {
  return [
    // Not connected yet: every tool must report the same error.
    ['pcsx2_status', {}],
    ['pcsx2_read_memory', { address: '0x00180000', length: 16 }],
    ['pcsx2_write_memory', { address: '0x00180000', data: '00' }],
    ['pcsx2_read_string', { address: '0x00180000' }],
    ['pcsx2_read_registers', {}],
    ['pcsx2_write_register', { index: 2, value: '0x1' }],
    ['pcsx2_disassemble', { address: '0x00100000' }],
    ['pcsx2_evaluate', { expression: '1+1' }],
    ['pcsx2_set_breakpoint', { address: '0x00100000' }],
    ['pcsx2_remove_breakpoint', { address: '0x00100000' }],
    ['pcsx2_list_breakpoints', {}],
    ['pcsx2_set_watchpoint', { address: '0x2000' }],
    ['pcsx2_remove_watchpoint', { address: '0x2000' }],
    ['pcsx2_list_watchpoints', {}],
    ['pcsx2_step', {}],
    ['pcsx2_step_over', {}],
    ['pcsx2_continue', {}],
    ['pcsx2_pause', {}],
    ['pcsx2_get_threads', {}],
    ['pcsx2_get_modules', {}],
    ['pcsx2_get_backtrace', {}],
    ['pcsx2_game_info', {}],
    ['pcsx2_save_state', { slot: 1 }],
    ['pcsx2_load_state', { slot: 1 }],
    ['pcsx2_find_pattern', { pattern: '48 65', start: '0x00180000', end: '0x00181000' }],
    ['pcsx2_memory_diff', { address: '0x00180000', length: 16 }],
    ['pcsx2_clear_all_breakpoints', {}],
    ['ps2recomp_list_overrides', {}],
    ['ps2recomp_lookup_function', { query: '0x0072e5c0' }],

    // Connect to both backends.
    ['pcsx2_connect', { debug_port: dsPort, pine_port: pinePort }],
    ['pcsx2_status', {}],

    // Memory
    ['pcsx2_read_memory', { address: '0x00180000', length: 48 }],
    ['pcsx2_read_memory', { address: '0x00180100', length: 64, format: 'hex' }],
    ['pcsx2_read_memory', { address: '0x00180100', length: 30, format: 'u32_array' }],
    ['pcsx2_read_memory', { address: '0x00180000', length: 40, format: 'ascii' }],
    ['pcsx2_read_memory', { address: '0x40000000', length: 16 }],
    ['pcsx2_read_memory', { address: 'zzz', length: 8 }],
    ['pcsx2_read_memory', { address: '0x00100000', length: 4096 }],
    ['pcsx2_write_memory', { address: '0x00190000', data: 'de ad be ef 01 02' }],
    ['pcsx2_write_memory', { address: '0x00190010', data: '48656c6c6f2c204c696e7578210000' }],
    ['pcsx2_read_memory', { address: '0x00190000', length: 32 }],
    ['pcsx2_read_string', { address: '0x00190010' }],
    ['pcsx2_read_string', { address: '0x00180000', max_length: 5 }],
    ['pcsx2_read_string', { address: '0x40000000' }],

    // Registers
    ['pcsx2_read_registers', {}],
    ['pcsx2_read_registers', { category: 0 }],
    ['pcsx2_read_registers', { category: 4 }],
    ['pcsx2_read_registers', { cpu: 'iop' }],
    ['pcsx2_write_register', { index: 2, value: '0x0123456789abcdef0011223344556677' }],
    ['pcsx2_write_register', { category: 2, index: 3, value: '3f800000' }],
    ['pcsx2_write_register', { index: 9, value: '0x42', cpu: 'iop' }],
    ['pcsx2_read_registers', { category: 0 }],
    ['pcsx2_read_registers', { category: 2 }],

    // Disassembly / expressions
    ['pcsx2_disassemble', { address: '0x00100000', count: 12 }],
    ['pcsx2_disassemble', { address: '0x00100100' }],
    ['pcsx2_disassemble', { address: '0x00010000', count: 5, cpu: 'iop' }],
    ['pcsx2_disassemble', { address: '0x01fffff8', count: 10 }],
    ['pcsx2_evaluate', { expression: 'v0 + 0x100' }],
    ['pcsx2_evaluate', { expression: 'sp - 4' }],
    ['pcsx2_evaluate', { expression: '[0x00190000]' }],
    ['pcsx2_evaluate', { expression: 'unknown_symbol' }],
    ['pcsx2_evaluate', { expression: 't0 * 2', cpu: 'iop' }],

    // Breakpoints
    ['pcsx2_list_breakpoints', {}],
    ['pcsx2_set_breakpoint', { address: '0x00100014' }],
    ['pcsx2_set_breakpoint', { address: '0x00100018', condition: 'v0 == 0x15', description: 'after load' }],
    ['pcsx2_set_breakpoint', { address: '0x0010001c', temporary: true, description: 'temp' }],
    ['pcsx2_set_breakpoint', { address: '0x00100020', condition: 'nonsense ==' }],
    ['pcsx2_list_breakpoints', {}],
    ['pcsx2_remove_breakpoint', { address: '0x00100020' }],
    ['pcsx2_list_breakpoints', {}],

    // Watchpoints
    ['pcsx2_list_watchpoints', {}],
    ['pcsx2_set_watchpoint', { address: '0x00002000' }],
    ['pcsx2_set_watchpoint', { address: '0x00002000', end: '0x00002010', type: 'read', action: 'log', description: 'reads of hp' }],
    ['pcsx2_set_watchpoint', { address: '0x00003000', type: 'onchange', action: 'both', condition: 'v0 != 0' }],
    ['pcsx2_set_watchpoint', { address: '0x00004000', type: 'readwrite' }],
    ['pcsx2_list_watchpoints', {}],
    ['pcsx2_remove_watchpoint', { address: '0x00004000' }],
    ['pcsx2_remove_watchpoint', { address: '0x00002000', end: '0x00002010' }],
    ['pcsx2_list_watchpoints', {}],

    // Execution
    ['pcsx2_step', {}],
    ['pcsx2_step', { count: 3 }],
    ['pcsx2_step', { count: 2, show_registers: true }],
    ['pcsx2_list_watchpoints', {}],
    ['pcsx2_step_over', {}],
    ['pcsx2_get_backtrace', {}],
    ['pcsx2_get_backtrace', { max_frames: 1 }],
    ['pcsx2_get_backtrace', { cpu: 'iop' }],
    ['pcsx2_continue', {}],
    ['pcsx2_status', {}],
    ['pcsx2_continue', {}],
    ['pcsx2_status', {}],
    ['pcsx2_pause', {}],
    ['pcsx2_list_breakpoints', {}],

    // BIOS data
    ['pcsx2_get_threads', {}],
    ['pcsx2_get_threads', { cpu: 'iop' }],
    ['pcsx2_get_modules', {}],

    // Search / diff (DebugServer backed)
    ['pcsx2_find_pattern', { pattern: '48 65 6c 6c 6f', start: '0x00180000', end: '0x001a0000' }],
    ['pcsx2_find_pattern', { pattern: '24??0010', start: '0x00100000', end: '0x00101000' }],
    ['pcsx2_find_pattern', { pattern: '0c', start: '0x00100000', end: '0x00110000', max_results: 3 }],
    ['pcsx2_find_pattern', { pattern: 'ff ee dd cc bb aa', start: '0x00100000', end: '0x00104000' }],
    ['pcsx2_find_pattern', { pattern: '', start: '0x00100000', end: '0x00101000' }],
    ['pcsx2_find_pattern', { pattern: '0c040040' }],
    ['pcsx2_memory_diff', { address: '0x00190000', length: 32 }],
    ['pcsx2_write_memory', { address: '0x00190004', data: 'aabb' }],
    ['pcsx2_memory_diff', { address: '0x00190000', length: 32 }],
    ['pcsx2_memory_diff', { address: '0x00190000', length: 32, name: 'second' }],
    ['pcsx2_memory_diff', { address: '0x00190000', length: 32, name: 'second' }],

    // Pine backed
    ['pcsx2_game_info', {}],
    ['pcsx2_save_state', { slot: 3 }],
    ['pcsx2_load_state', { slot: 3 }],
    ['pcsx2_load_state', { slot: 7 }],

    // PS2Recomp
    ['ps2recomp_list_overrides', {}],
    ['ps2recomp_lookup_function', { query: '0x0072e5c0' }],
    ['ps2recomp_lookup_function', { query: '0072E5C0' }],
    ['ps2recomp_lookup_function', { query: 'leafFunction' }],
    ['ps2recomp_lookup_function', { query: 'does-not-exist' }],

    // Clean up
    ['pcsx2_clear_all_breakpoints', {}],
    ['pcsx2_list_breakpoints', {}],
    ['pcsx2_list_watchpoints', {}],
    ['pcsx2_status', {}],
  ];
}

/** Session 2: Pine only (no DebugServer), exercising the Pine fallbacks. */
function pineOnlySession(dsPort, pinePort) {
  return [
    ['pcsx2_connect', { mode: 'pine', debug_port: dsPort, pine_port: pinePort }],
    ['pcsx2_status', {}],
    ['pcsx2_read_memory', { address: '0x00200000', length: 32 }],
    ['pcsx2_read_memory', { address: '0x00200100', length: 16, format: 'u32_array' }],
    ['pcsx2_read_string', { address: '0x00200000', max_length: 32 }],
    ['pcsx2_write_memory', { address: '0x00200200', data: '0102030405' }],
    ['pcsx2_read_memory', { address: '0x00200200', length: 8, format: 'hex' }],
    ['pcsx2_find_pattern', { pattern: '50 69 6e', start: '0x00200000', end: '0x00200040' }],
    ['pcsx2_memory_diff', { address: '0x00200200', length: 8 }],
    ['pcsx2_write_memory', { address: '0x00200201', data: 'ff' }],
    ['pcsx2_memory_diff', { address: '0x00200200', length: 8 }],
    ['pcsx2_read_registers', {}],
    ['pcsx2_disassemble', { address: '0x00100000' }],
    ['pcsx2_game_info', {}],
    ['pcsx2_save_state', { slot: 0 }],
    ['pcsx2_load_state', { slot: 9 }],
  ];
}

/** Session 3: DebugServer only, and connecting to things that are not there. */
function debugOnlySession(dsPort, pinePort, deadPort) {
  return [
    ['pcsx2_connect', { mode: 'debug', debug_port: deadPort, pine_port: pinePort }],
    ['pcsx2_status', {}],
    ['pcsx2_connect', { mode: 'debug', debug_port: dsPort, pine_port: pinePort }],
    ['pcsx2_status', {}],
    ['pcsx2_game_info', {}],
    ['pcsx2_read_string', { address: '0x00180000' }],
  ];
}

/** Session 4: nothing is listening at all. */
function nothingThereSession(deadPort, deadPine) {
  return [
    ['pcsx2_connect', { debug_port: deadPort, pine_port: deadPine }],
    ['pcsx2_status', {}],
    ['pcsx2_read_memory', { address: '0x00100000', length: 4 }],
  ];
}

// ---- stack runner ------------------------------------------------------------

async function runStack(kind, ports, sessions) {
  // Both stacks use the same port numbers so their outputs are comparable.
  const ds = await startDebugServer(kind === 'original' ? DS_ORIGINAL : DS_LINUX, ports.ds);

  const pine = new FakePine();
  if (kind === 'original') await pine.listenTcp(ports.pine);
  else await pine.listenUnix(path.join(runtimeDir, `pcsx2.sock.${ports.pine}`));

  const results = [];
  try {
    for (const script of sessions) {
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [kind === 'original' ? MCP_ORIGINAL : MCP_LINUX],
        env: { ...process.env, PS2RECOMP_ROOT: recompRoot, XDG_RUNTIME_DIR: runtimeDir, PCSX2_PINE_SOCKET: '', PCSX2_PINE_TRANSPORT: '' },
        stderr: 'ignore',
      });
      const client = new Client({ name: 'diff-test', version: '1.0.0' });
      await client.connect(transport);
      try {
        const session = [];
        for (const [name, args] of script) {
          const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 120000 });
          session.push({ name, args, isError: r.isError === true, text: r.content.map((c) => c.text).join('\n') });
        }
        const tools = (await client.listTools()).tools.map((t) => ({ name: t.name, args: Object.keys(t.inputSchema.properties ?? {}).sort() }));
        const resources = [];
        for (const uri of ['ps2://memory_map', 'ps2://debug_protocol']) resources.push((await client.readResource({ uri })).contents[0].text);
        results.push({ session, tools, resources });
      } finally {
        await client.close();
      }
    }
  } finally {
    await ds.stop();
    await pine.close();
  }
  return { results, pine };
}

let original;
let linux;
let ports;

before(async () => {
  requireBuilt();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pcsx2-mcp-diff-'));
  recompRoot = path.join(tmp, 'PS2Recomp');
  runtimeDir = path.join(tmp, 'run');
  fs.mkdirSync(runtimeDir);
  makeRecompFixture(recompRoot);
  ports = { ds: await freePort(), pine: await freePort(), dead: await freePort(), deadPine: await freePort() };
  const sessions = [
    fullSession(ports.ds, ports.pine),
    pineOnlySession(ports.ds, ports.pine),
    debugOnlySession(ports.ds, ports.pine, ports.dead),
    nothingThereSession(ports.dead, ports.deadPine),
  ];
  original = await runStack('original', ports, sessions);
  linux = await runStack('linux', ports, sessions);
});

after(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const TOOL_NAMES = [
  'pcsx2_connect', 'pcsx2_status', 'pcsx2_read_memory', 'pcsx2_write_memory', 'pcsx2_read_string', 'pcsx2_find_pattern',
  'pcsx2_memory_diff', 'pcsx2_read_registers', 'pcsx2_write_register', 'pcsx2_disassemble', 'pcsx2_evaluate',
  'pcsx2_set_breakpoint', 'pcsx2_remove_breakpoint', 'pcsx2_list_breakpoints', 'pcsx2_set_watchpoint',
  'pcsx2_remove_watchpoint', 'pcsx2_list_watchpoints', 'pcsx2_clear_all_breakpoints', 'pcsx2_step', 'pcsx2_step_over',
  'pcsx2_continue', 'pcsx2_pause', 'pcsx2_get_threads', 'pcsx2_get_modules', 'pcsx2_get_backtrace', 'pcsx2_game_info',
  'pcsx2_save_state', 'pcsx2_load_state', 'ps2recomp_lookup_function', 'ps2recomp_list_overrides',
];

test('both servers expose the same 30 tools with the same parameters', () => {
  assert.equal(TOOL_NAMES.length, 30);
  const o = original.results[0].tools;
  const l = linux.results[0].tools;
  assert.deepEqual(l, o);
  assert.deepEqual(o.map((t) => t.name).sort(), [...TOOL_NAMES].sort());
});

test('every one of the 30 tools is exercised by the scripted sessions', () => {
  const called = new Set(original.results.flatMap((r) => r.session.map((c) => c.name)));
  for (const t of TOOL_NAMES) assert.ok(called.has(t), `${t} never called`);
});

test('resources are identical', () => {
  assert.deepEqual(linux.results[0].resources, original.results[0].resources);
});

for (const [idx, label] of [[0, 'full session (DebugServer + Pine)'], [1, 'Pine-only session'], [2, 'DebugServer-only session']]) {
  test(`tool results are identical: ${label}`, () => {
    const o = original.results[idx].session;
    const l = linux.results[idx].session;
    assert.equal(l.length, o.length);
    for (let i = 0; i < o.length; i++) {
      const where = `call #${i} ${o[i].name} ${JSON.stringify(o[i].args)}`;
      assert.equal(l[i].isError, o[i].isError, `${where}: isError differs`);
      assert.equal(l[i].text, o[i].text, `${where}: text differs`);
    }
  });
}

test('nothing running: same output except the OS error for the missing Pine endpoint', () => {
  const o = original.results[3].session;
  const l = linux.results[3].session;
  const pineTcp = `connect ECONNREFUSED 127.0.0.1:${ports.deadPine}`;
  const pineUnix = `connect ENOENT ${path.join(runtimeDir, `pcsx2.sock.${ports.deadPine}`)}`;
  assert.ok(o[0].text.includes(pineTcp), o[0].text);
  assert.ok(l[0].text.includes(pineUnix), l[0].text);
  assert.equal(l[0].text.replace(pineUnix, '<pine error>'), o[0].text.replace(pineTcp, '<pine error>'));
  for (let i = 1; i < o.length; i++) {
    assert.equal(l[i].text, o[i].text);
    assert.equal(l[i].isError, o[i].isError);
  }
});

test('Pine side effects (save/load slots) are identical', () => {
  assert.deepEqual(linux.pine.savedSlots, original.pine.savedSlots);
  assert.deepEqual(linux.pine.loadedSlots, original.pine.loadedSlots);
  assert.deepEqual([...linux.pine.mem.entries()].sort(), [...original.pine.mem.entries()].sort());
});

test('Linux reaches Pine through the Unix socket, the original through TCP', () => {
  const o = original.results[0].session.find((c) => c.name === 'pcsx2_connect');
  const l = linux.results[0].session.find((c) => c.name === 'pcsx2_connect');
  assert.match(o.text, /✅ Pine IPC: connected \(FAKE GAME: THE TEST\)/);
  assert.equal(l.text, o.text);
});

test('transcript sanity: results carry real data, not just errors', () => {
  const s = linux.results[0].session;
  const find = (name, pred = () => true) => s.find((c) => c.name === name && pred(c.args) && !c.isError);
  assert.match(find('pcsx2_read_string', (a) => a.address === '0x00190010').text, /^"Hello, Linux!" \(13 chars\)$/);
  assert.match(find('pcsx2_disassemble', (a) => a.address === '0x00100000').text, /0x00100004:\s+0x0c040040\s+jal/);
  assert.match(find('pcsx2_evaluate', (a) => a.expression === 'sp - 4').text, /= 0x1fffefc/);
  assert.match(find('pcsx2_get_threads').text, /^3 threads:/);
  assert.match(find('pcsx2_get_modules').text, /^4 modules:\nsysmem \(v257\)/);
  assert.match(find('pcsx2_game_info').text, /Title: FAKE GAME: THE TEST\nID: SLUS-99999/);
  assert.match(find('ps2recomp_list_overrides').text, /^3 overrides:/);
  const watch = s.filter((c) => c.name === 'pcsx2_list_watchpoints' && !c.isError).map((c) => c.text);
  assert.ok(watch.some((t) => /hits/.test(t) && !/ 0 hits/.test(t.split('\n')[1] ?? '')), watch.join('\n---\n'));
});
