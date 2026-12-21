// Differential test: the original Windows DebugServer.cpp vs the Linux port.
//
// Both are compiled against the same deterministic fake emulator (see
// tests/debugserver/fake). Every request below is sent to both servers in the
// same order, and the raw response lines must be byte-for-byte identical.
// The sequence is stateful (breakpoints set, memory written, CPU stepped ...)
// so state changes are compared as well as single responses.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DS_LINUX, DS_ORIGINAL, LineClient, requireBuilt, startDebugServer } from './helpers.mjs';

const R = (o) => JSON.stringify(o);

// Every DebugServer command, with the parameter variants the MCP server and
// hand-written clients use (numbers, hex strings, decimal strings, defaults,
// clamps, invalid input, both CPUs).
export const CORPUS = [
  // --- status / unknown ---
  R({ cmd: 'status' }),
  R({ cmd: 'status', cpu: 'iop' }),
  R({ cmd: 'status', cpu: 'IOP' }),
  R({ cmd: 'status', cpu: 'r3000' }),
  R({ cmd: 'status', cpu: 'something-else' }),
  R({ cmd: 'nope' }),
  R({}),
  'this is not json',
  '{"cmd":"status","extra":{"nested":true}}',
  '  {  "cmd" : "status" , "cpu" : "ee" }  ',

  // --- registers ---
  R({ cmd: 'read_registers' }),
  R({ cmd: 'read_registers', cpu: 'ee', category: 0 }),
  R({ cmd: 'read_registers', category: 1 }),
  R({ cmd: 'read_registers', category: 2 }),
  R({ cmd: 'read_registers', category: 6 }),
  R({ cmd: 'read_registers', category: '0x4' }),
  R({ cmd: 'read_registers', cpu: 'iop' }),
  R({ cmd: 'read_registers', cpu: 'iop', category: 0 }),
  R({ cmd: 'write_register', category: 0, index: 2, value: '0x0123456789abcdef0011223344556677' }),
  R({ cmd: 'write_register', category: 0, index: 3, value: 'deadbeef' }),
  R({ cmd: 'write_register', category: 0, index: 4, value: '0X10' }),
  R({ cmd: 'write_register', category: 2, index: 1, value: '0x3f800000' }),
  R({ cmd: 'write_register', category: 0, index: 0, value: '0xffffffff' }),
  R({ cmd: 'write_register', category: 0, index: 5 }),
  R({ cmd: 'write_register', cpu: 'iop', category: 0, index: 8, value: '0xabcdef01' }),
  R({ cmd: 'read_registers', category: 0 }),
  R({ cmd: 'read_registers', category: 2 }),
  R({ cmd: 'read_registers', cpu: 'iop' }),
  R({ cmd: 'set_pc', value: '0x00100100' }),
  R({ cmd: 'status' }),
  R({ cmd: 'set_pc', value: 1048576 }),
  R({ cmd: 'set_pc', value: '1048576' }),
  R({ cmd: 'set_pc', cpu: 'iop', value: '0x00010000' }),

  // --- memory ---
  R({ cmd: 'read_memory', address: '0x00180000', length: 32 }),
  R({ cmd: 'read_memory', address: '0x00180100', length: 64 }),
  R({ cmd: 'read_memory', address: 1572864, length: 16 }),
  R({ cmd: 'read_memory', address: '0x00180000' }),
  R({ cmd: 'read_memory', address: '0x01fffff8', length: 16 }),
  R({ cmd: 'read_memory', address: '0x40000000', length: 8 }),
  R({ cmd: 'read_memory', address: '0x00100000', length: 100000 }),
  R({ cmd: 'read_memory', address: '0x00100000', length: 0 }),
  R({ cmd: 'read_memory', cpu: 'iop', address: '0x00018000', length: 24 }),
  R({ cmd: 'write_memory', address: '0x00190000', data: '0102030405060708' }),
  R({ cmd: 'write_memory', address: '0x00190010', data: 'ABCDEF' }),
  R({ cmd: 'write_memory', address: '0x00190020', data: 'abc' }),
  R({ cmd: 'write_memory', address: '0x00190030', data: '' }),
  R({ cmd: 'write_memory', address: '0x00190040', data: 'zz11' }),
  R({ cmd: 'write_memory', address: '0x00190050', data: '48656c6c6f2c204c696e757821000000' }),
  R({ cmd: 'write_memory', address: '0x40000000', data: '1122' }),
  R({ cmd: 'read_memory', address: '0x00190000', length: 96 }),
  R({ cmd: 'read_string', address: '0x00180000' }),
  R({ cmd: 'read_string', address: '0x00180000', max_length: 5 }),
  R({ cmd: 'read_string', address: '0x00190050' }),
  R({ cmd: 'read_string', address: '0x00180000', max_length: 999999 }),
  R({ cmd: 'read_string', address: '0x40000000' }),
  R({ cmd: 'read_string', cpu: 'iop', address: '0x00018000' }),
  R({ cmd: 'is_valid_address', address: '0x00100000' }),
  R({ cmd: 'is_valid_address', address: '0x80100000' }),
  R({ cmd: 'is_valid_address', address: '0x40000000' }),
  R({ cmd: 'is_valid_address', cpu: 'iop', address: '0x00300000' }),

  // --- disassembly / expressions ---
  R({ cmd: 'disassemble', address: '0x00100000', count: 8 }),
  R({ cmd: 'disassemble', address: '0x00100000', count: 8, simplify: false }),
  R({ cmd: 'disassemble', address: '0x00100100', count: 4, simplify: true }),
  R({ cmd: 'disassemble', address: '0x00100000' }),
  R({ cmd: 'disassemble', address: '0x01fffff0', count: 10 }),
  R({ cmd: 'disassemble', address: '0x00100000', count: 1000 }),
  R({ cmd: 'disassemble', cpu: 'iop', address: '0x00010000', count: 6 }),
  R({ cmd: 'evaluate', expression: '1 + 2 * 3' }),
  R({ cmd: 'evaluate', expression: 'v0 + 0x100' }),
  R({ cmd: 'evaluate', expression: 'sp - 4' }),
  R({ cmd: 'evaluate', expression: 'gp + 0x20' }),
  R({ cmd: 'evaluate', expression: '[0x00190000]' }),
  R({ cmd: 'evaluate', expression: 'pc == 0x00100000' }),
  R({ cmd: 'evaluate', expression: '-1' }),
  R({ cmd: 'evaluate', expression: 'not_a_symbol + 1' }),
  R({ cmd: 'evaluate', expression: '(1 + 2' }),
  R({ cmd: 'evaluate', expression: '10 / 0' }),
  R({ cmd: 'evaluate' }),
  R({ cmd: 'evaluate', expression: 'quote " and backslash \\ inside' }),
  R({ cmd: 'evaluate', cpu: 'iop', expression: 't0 + 1' }),

  // --- breakpoints ---
  R({ cmd: 'list_breakpoints' }),
  R({ cmd: 'set_breakpoint', address: '0x00100010' }),
  R({ cmd: 'set_breakpoint', address: '0x00100014', description: 'after call' }),
  R({ cmd: 'set_breakpoint', address: '0x00100018', condition: 'v0 == 0x15', description: 'cond "bp"' }),
  R({ cmd: 'set_breakpoint', address: '0x0010001c', condition: 'bad_symbol == 1' }),
  R({ cmd: 'set_breakpoint', address: '0x00100020', temporary: true }),
  R({ cmd: 'set_breakpoint', address: '0x00100024', enabled: false }),
  R({ cmd: 'set_breakpoint', address: 1048616 }),
  R({ cmd: 'set_breakpoint', cpu: 'iop', address: '0x00010008', description: 'iop bp' }),
  R({ cmd: 'list_breakpoints' }),
  R({ cmd: 'list_breakpoints', cpu: 'iop' }),
  R({ cmd: 'remove_breakpoint', address: '0x00100028' }),
  R({ cmd: 'remove_breakpoint', address: '0x00999999' }),
  R({ cmd: 'list_breakpoints' }),

  // --- memchecks ---
  R({ cmd: 'list_memchecks' }),
  R({ cmd: 'set_memcheck', address: '0x00002000' }),
  R({ cmd: 'set_memcheck', address: '0x00003000', end: '0x00003010', type: 'read', action: 'log', description: 'reads' }),
  R({ cmd: 'set_memcheck', address: '0x00004000', type: 'readwrite', action: 'both' }),
  R({ cmd: 'set_memcheck', address: '0x00005000', type: 'access' }),
  R({ cmd: 'set_memcheck', address: '0x00006000', type: 'onchange', condition: 'v0 != 0' }),
  R({ cmd: 'set_memcheck', address: '0x00007000', type: 'weird', action: 'weird', condition: '((' }),
  R({ cmd: 'set_memcheck', cpu: 'iop', address: '0x00001000', description: 'iop mc' }),
  R({ cmd: 'list_memchecks' }),
  R({ cmd: 'list_memchecks', cpu: 'iop' }),
  R({ cmd: 'remove_memcheck', address: '0x00005000' }),
  R({ cmd: 'remove_memcheck', address: '0x00003000', end: '0x00003010' }),
  R({ cmd: 'list_memchecks' }),
  R({ cmd: 'set_memcheck', address: '0x00002000', type: 'readwrite', description: 'hp' }),

  // --- execution control ---
  R({ cmd: 'set_pc', value: '0x00100000' }),
  R({ cmd: 'clear_breakpoints' }),
  R({ cmd: 'list_breakpoints' }),
  R({ cmd: 'list_memchecks' }),
  R({ cmd: 'set_memcheck', address: '0x00002000', type: 'readwrite', description: 'hp' }),
  R({ cmd: 'step' }),
  R({ cmd: 'step' }),
  R({ cmd: 'read_registers', category: 0 }),
  R({ cmd: 'step' }),
  R({ cmd: 'step' }),
  R({ cmd: 'step' }),
  R({ cmd: 'list_memchecks' }),
  R({ cmd: 'set_pc', value: '0x00100000' }),
  R({ cmd: 'step' }),
  R({ cmd: 'step_over' }),
  R({ cmd: 'list_memchecks' }),
  R({ cmd: 'status' }),
  R({ cmd: 'step_over' }),
  R({ cmd: 'list_breakpoints' }),
  R({ cmd: 'set_breakpoint', address: '0x00100010' }),
  R({ cmd: 'set_pc', value: '0x00100000' }),
  R({ cmd: 'resume' }),
  R({ cmd: 'status' }),
  R({ cmd: 'resume' }),
  R({ cmd: 'status' }),
  R({ cmd: 'pause' }),
  R({ cmd: 'status' }),
  R({ cmd: 'set_pc', value: '0x00100000' }),
  R({ cmd: 'set_breakpoint', address: '0x00100014', condition: 'v0 == 0x16' }),
  R({ cmd: 'set_breakpoint', address: '0x00100018', condition: 'v0 == 0x15' }),
  R({ cmd: 'remove_breakpoint', address: '0x00100010' }),
  R({ cmd: 'resume' }),
  R({ cmd: 'status' }),
  R({ cmd: 'list_memchecks' }),
  R({ cmd: 'step', cpu: 'iop' }),
  R({ cmd: 'step', cpu: 'iop' }),
  R({ cmd: 'step_over', cpu: 'iop' }),
  R({ cmd: 'status', cpu: 'iop' }),

  // --- BIOS data / backtrace ---
  R({ cmd: 'get_threads' }),
  R({ cmd: 'get_threads', cpu: 'iop' }),
  R({ cmd: 'get_modules' }),
  R({ cmd: 'get_modules', cpu: 'iop' }),
  R({ cmd: 'get_backtrace' }),
  R({ cmd: 'get_backtrace', max_frames: 2 }),
  R({ cmd: 'get_backtrace', max_frames: 500 }),
  R({ cmd: 'get_backtrace', max_frames: 0 }),
  R({ cmd: 'get_backtrace', cpu: 'iop' }),
  R({ cmd: 'write_register', category: 0, index: 31, value: '0' }),
  R({ cmd: 'get_backtrace' }),

  // --- final cleanup ---
  R({ cmd: 'clear_breakpoints' }),
  R({ cmd: 'list_breakpoints', cpu: 'iop' }),
  R({ cmd: 'list_memchecks', cpu: 'iop' }),
];

let original;
let linux;

before(async () => {
  requireBuilt();
  original = await startDebugServer(DS_ORIGINAL);
  linux = await startDebugServer(DS_LINUX);
});

after(async () => {
  await original?.stop();
  await linux?.stop();
});

test('every DebugServer command returns byte-identical responses (stateful corpus)', async () => {
  const a = await LineClient.connect(original.port);
  const b = await LineClient.connect(linux.port);
  try {
    for (const [i, req] of CORPUS.entries()) {
      const ra = await a.request(req);
      const rb = await b.request(req);
      assert.equal(rb, ra, `request #${i} ${req} differs`);
      // Every response is valid JSON.
      JSON.parse(ra);
    }
  } finally {
    a.close();
    b.close();
  }
});

test('all 23 documented commands are covered by the corpus', () => {
  const cmds = new Set(CORPUS.map((l) => { try { return JSON.parse(l).cmd; } catch { return undefined; } }));
  const expected = ['status', 'read_registers', 'write_register', 'set_pc', 'read_memory', 'write_memory', 'read_string',
    'disassemble', 'evaluate', 'set_breakpoint', 'remove_breakpoint', 'list_breakpoints', 'set_memcheck', 'remove_memcheck',
    'list_memchecks', 'pause', 'resume', 'step', 'step_over', 'get_threads', 'get_modules', 'is_valid_address',
    'clear_breakpoints', 'get_backtrace'];
  for (const c of expected) assert.ok(cmds.has(c), `corpus misses ${c}`);
});

test('line framing: pipelined requests, CRLF, blank lines and split packets', async () => {
  const pipelined = [R({ cmd: 'evaluate', expression: '2+2' }), R({ cmd: 'status' }), R({ cmd: 'get_modules', cpu: 'iop' })];
  const results = [];
  for (const srv of [original, linux]) {
    const c = await LineClient.connect(srv.port);
    try {
      c.writeRaw(pipelined.join('\r\n') + '\r\n\n\n');
      const lines = [];
      for (let i = 0; i < pipelined.length; i++) lines.push(await c.nextLine());
      // A request split in three packets.
      c.writeRaw('{"cmd":"eva');
      await new Promise((r) => setTimeout(r, 30));
      c.writeRaw('luate","expression":');
      await new Promise((r) => setTimeout(r, 30));
      c.writeRaw('"7*6"}\n');
      lines.push(await c.nextLine());
      results.push(lines);
    } finally {
      c.close();
    }
  }
  assert.deepEqual(results[1], results[0]);
  assert.equal(results[0][3], '{"ok":true,"result":42,"hex":"0x2a"}');
});

test('large responses (64 KiB read_memory) arrive intact on both', async () => {
  const req = R({ cmd: 'read_memory', address: '0x00100000', length: 65536 });
  const out = [];
  for (const srv of [original, linux]) {
    const c = await LineClient.connect(srv.port);
    try { out.push(await c.request(req)); } finally { c.close(); }
  }
  assert.equal(out[1], out[0]);
  assert.equal(JSON.parse(out[0]).hex.length, 65536 * 2);
});

test('Linux server survives clients that hang up before reading the reply (SIGPIPE)', async () => {
  for (let i = 0; i < 5; i++) {
    const c = await LineClient.connect(linux.port);
    c.writeRaw(R({ cmd: 'read_memory', address: '0x00100000', length: 65536 }) + '\n');
    c.close();
  }
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(linux.proc.exitCode, null, `ds_linux died: ${linux.stderr}`);
  const c = await LineClient.connect(linux.port);
  try {
    assert.equal(await c.request(R({ cmd: 'evaluate', expression: '1' })), '{"ok":true,"result":1,"hex":"0x1"}');
  } finally {
    c.close();
  }
});

test('golden values for a few commands (sanity check of the fake + protocol)', async () => {
  const c = await LineClient.connect(linux.port);
  try {
    assert.equal(await c.request(R({ cmd: 'read_string', address: '0x00180000' })),
      '{"ok":true,"string":"Hello from the Emotion Engine!","length":30}');
    assert.equal(await c.request(R({ cmd: 'is_valid_address', address: '0x40000000' })), '{"ok":true,"valid":false}');
    assert.equal(await c.request(R({ cmd: 'write_memory', address: '0x001a0000', data: 'cafebabe' })), '{"ok":true,"written":4}');
    assert.equal(await c.request(R({ cmd: 'read_memory', address: '0x001a0000', length: 4 })),
      '{"ok":true,"address":"0x001a0000","length":4,"hex":"cafebabe"}');
  } finally {
    c.close();
  }
});
