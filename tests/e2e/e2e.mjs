// Drives a real PCSX2 (booted by run-e2e.sh) through the Linux MCP server.
// Prints a transcript and fails on any unexpected result.
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { createRequire } from 'node:module';

const [, , mcpEntry, port] = process.argv;
const require = createRequire(path.join(path.dirname(mcpEntry), '..', 'package.json'));
const { Client } = await import(require.resolve('@modelcontextprotocol/sdk/client/index.js'));
const { StdioClientTransport } = await import(require.resolve('@modelcontextprotocol/sdk/client/stdio.js'));

const client = new Client({ name: 'pcsx2-e2e', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [mcpEntry], env: { ...process.env }, stderr: 'inherit' }));

let failures = 0;
async function call(name, args = {}, check) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.map((c) => c.text).join('\n');
  console.log(`\n▶ ${name} ${JSON.stringify(args)}${r.isError ? '  [isError]' : ''}\n${text}`);
  try {
    if (check) check(text, r);
  } catch (e) {
    failures++;
    console.log(`✗ CHECK FAILED: ${e.message}`);
  }
  return text;
}

await call('pcsx2_connect', { debug_port: Number(port) }, (t) => {
  assert.match(t, /✅ DebugServer: connected/);
  assert.match(t, /✅ Pine IPC: connected/);
});
await call('pcsx2_status', {}, (t) => assert.match(t, /EE PC: 0x[0-9a-f]{8} \| Paused: (true|false) \| Cycles: \d+/));
await call('pcsx2_pause', {}, (t) => assert.match(t, /^Paused at PC=0x[0-9a-f]{8}$/));
await call('pcsx2_write_memory', { address: '0x00100000', data: '4000040c 00000000 10002424' }, (t) => assert.equal(t, 'Wrote 12 bytes to 0x100000'));
await call('pcsx2_read_memory', { address: '0x00100000', length: 16 }, (t) => assert.match(t, /00100000  40 00 04 0c 00 00 00 00  10 00 24 24 00 00 00 00/));
await call('pcsx2_disassemble', { address: '0x00100000', count: 3 }, (t) => {
  assert.match(t, /0x00100000:\s+0x0c040040\s+jal/);
  assert.match(t, /0x00100004:\s+0x00000000\s+nop/);
});
await call('pcsx2_write_memory', { address: '0x00180000', data: '48656c6c6f2c204c696e75782100' });
await call('pcsx2_read_string', { address: '0x00180000' }, (t) => assert.equal(t, '"Hello, Linux!" (13 chars)'));
await call('pcsx2_find_pattern', { pattern: '48 65 6c ?? 6f', start: '0x00170000', end: '0x00190000' }, (t) => assert.match(t, /0x00180000/));
await call('pcsx2_write_register', { category: 0, index: 2, value: '0x0123456789abcdef0011223344556677' });
await call('pcsx2_read_registers', { category: 0 }, (t) => {
  assert.match(t, /--- GPR \(128-bit × 35\) ---/);
  assert.match(t, /v0\s+= 0x44556677\.00112233\.89ABCDEF\.01234567/i);
});
await call('pcsx2_evaluate', { expression: 'v0 + 0x100' }, (t) => assert.match(t, /= 0x11223344556777 \(4822678189205367\)$/));
await call('pcsx2_set_breakpoint', { address: '0x00100008', condition: 'v0 == 0x15', description: 'e2e' }, (t) => assert.match(t, /Breakpoint set at 0x00100008 \[condition: v0 == 0x15\]/));
await call('pcsx2_list_breakpoints', {}, (t) => assert.match(t, /0x00100008 ✅ \[cond: v0 == 0x15\] — e2e/));
await call('pcsx2_set_watchpoint', { address: '0x00200000', type: 'write', description: 'hp' }, (t) => assert.match(t, /Watchpoint \(write\/break\) set at 0x00200000-0x200004/));
await call('pcsx2_list_watchpoints', {}, (t) => assert.match(t, /0x00200000-0x00200004 \| 0 hits/));
await call('pcsx2_remove_watchpoint', { address: '0x00200000' });
await call('pcsx2_remove_breakpoint', { address: '0x00100008' });
await call('pcsx2_clear_all_breakpoints', {}, (t) => assert.equal(t, 'All breakpoints and watchpoints cleared.'));
await call('pcsx2_list_breakpoints', {}, (t) => assert.equal(t, 'No breakpoints set.'));
await call('pcsx2_get_threads', {});
await call('pcsx2_get_modules', {});
await call('pcsx2_get_backtrace', {});
await call('pcsx2_memory_diff', { address: '0x00180000', length: 16 }, (t) => assert.match(t, /Snapshot "default" saved/));
await call('pcsx2_write_memory', { address: '0x00180001', data: '45' });
await call('pcsx2_memory_diff', { address: '0x00180000', length: 16 }, (t) => assert.match(t, /1 byte\(s\) changed:\n  \+0x0001 \(0x180001\): 65 → 45/));
await call('pcsx2_game_info', {}, (t) => assert.match(t, /PCSX2: /));
await call('pcsx2_continue', {}, (t) => assert.match(t, /^Resumed/));
await call('pcsx2_status', {}, (t) => assert.match(t, /Paused: false/));
await call('pcsx2_pause', {});

await client.close();
if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nE2E OK: real PCSX2 + Linux DebugServer + Pine (Unix socket) + Linux MCP server');
