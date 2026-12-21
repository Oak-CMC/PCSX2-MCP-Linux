// Unit tests for the Pine endpoint resolution (mirrors PINEServer::Initialize in PCSX2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pineSocketPath, pineSocketCandidates, pineUsesTcp, PINE_DEFAULT_SLOT } from '../dist/pine-client.js';

test('Linux: $XDG_RUNTIME_DIR/pcsx2.sock for the default slot', () => {
  assert.equal(PINE_DEFAULT_SLOT, 28011);
  assert.equal(pineSocketPath(28011, { XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux'), '/run/user/1000/pcsx2.sock');
});

test('Linux: other slots get a ".<slot>" suffix', () => {
  assert.equal(pineSocketPath(28012, { XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux'), '/run/user/1000/pcsx2.sock.28012');
});

const none = () => false;

test('Linux: falls back to /tmp without XDG_RUNTIME_DIR', () => {
  assert.equal(pineSocketPath(28011, {}, 'linux', 1000, none), '/tmp/pcsx2.sock');
  assert.equal(pineSocketPath(5, {}, 'linux', 1000, none), '/tmp/pcsx2.sock.5');
  assert.equal(pineSocketPath(28011, {}, 'linux', undefined, none), '/tmp/pcsx2.sock');
});

test('Linux: without XDG_RUNTIME_DIR, finds the socket in /run/user/<uid>', () => {
  // The MCP client may start the server without XDG_RUNTIME_DIR while PCSX2 has it.
  assert.deepEqual(pineSocketCandidates(28011, {}, 'linux', 1000), ['/run/user/1000/pcsx2.sock', '/tmp/pcsx2.sock']);
  const at = (p) => (q) => q === p;
  assert.equal(pineSocketPath(28011, {}, 'linux', 1000, at('/run/user/1000/pcsx2.sock')), '/run/user/1000/pcsx2.sock');
  assert.equal(pineSocketPath(28011, {}, 'linux', 1000, at('/tmp/pcsx2.sock')), '/tmp/pcsx2.sock');
  assert.equal(pineSocketPath(28012, {}, 'linux', 1000, at('/run/user/1000/pcsx2.sock.28012')), '/run/user/1000/pcsx2.sock.28012');
});

test('Linux: XDG_RUNTIME_DIR, when set, is the only place looked at', () => {
  assert.deepEqual(pineSocketCandidates(28011, { XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux', 1000), ['/run/user/1000/pcsx2.sock']);
});

test('macOS uses $TMPDIR, not XDG_RUNTIME_DIR', () => {
  assert.equal(pineSocketPath(28011, { TMPDIR: '/var/folders/x', XDG_RUNTIME_DIR: '/nope' }, 'darwin'), '/var/folders/x/pcsx2.sock');
});

test('PCSX2_PINE_SOCKET overrides the path', () => {
  assert.equal(pineSocketPath(28011, { PCSX2_PINE_SOCKET: '/custom/pine.sock', XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux'), '/custom/pine.sock');
});

test('transport: TCP on Windows, Unix socket elsewhere, overridable', () => {
  assert.equal(pineUsesTcp({}, 'win32'), true);
  assert.equal(pineUsesTcp({}, 'linux'), false);
  assert.equal(pineUsesTcp({}, 'darwin'), false);
  assert.equal(pineUsesTcp({ PCSX2_PINE_TRANSPORT: 'tcp' }, 'linux'), true);
  assert.equal(pineUsesTcp({ PCSX2_PINE_TRANSPORT: 'unix' }, 'win32'), false);
});
