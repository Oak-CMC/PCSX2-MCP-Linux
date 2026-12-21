// Shared helpers for the differential test suite.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DS_BUILD_DIR = process.env.DS_BUILD_DIR || path.resolve(PKG_ROOT, '..', 'tests', 'debugserver', 'build');
export const DS_ORIGINAL = path.join(DS_BUILD_DIR, 'ds_original');
export const DS_LINUX = path.join(DS_BUILD_DIR, 'ds_linux');
export const MCP_LINUX = path.join(PKG_ROOT, 'dist', 'index.js');
export const MCP_ORIGINAL = path.join(PKG_ROOT, 'test', 'reference', 'original', 'dist', 'index.js');

export function requireBuilt() {
  for (const f of [DS_ORIGINAL, DS_LINUX, MCP_LINUX, MCP_ORIGINAL]) {
    if (!fs.existsSync(f)) throw new Error(`${f} is missing. Run "npm run build && npm run build:test-servers" first.`);
  }
}

/** Ask the OS for a free TCP port on 127.0.0.1. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Start a fake-backed DebugServer binary and wait until it accepts connections. */
export async function startDebugServer(binary, fixedPort) {
  const port = fixedPort ?? await freePort();
  const proc = spawn(binary, [String(port)], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d; });
  await new Promise((resolve, reject) => {
    let out = '';
    proc.stdout.on('data', (d) => { out += d; if (out.includes('READY')) resolve(); });
    proc.once('exit', (code) => reject(new Error(`${binary} exited early (${code}): ${stderr}`)));
  });
  // The original server binds on its own thread; retry until it listens.
  for (let i = 0; i < 100; i++) {
    try {
      const c = await LineClient.connect(port);
      c.close();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 20));
    }
  }
  return {
    port,
    proc,
    get stderr() { return stderr; },
    async stop() {
      if (proc.exitCode !== null) return;
      proc.stdin.end();
      await new Promise((r) => { proc.once('exit', r); setTimeout(() => { proc.kill('SIGKILL'); r(); }, 3000); });
    },
  };
}

/** Minimal newline-delimited client that returns raw response lines. */
export class LineClient {
  static connect(port) {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: '127.0.0.1', port }, () => resolve(new LineClient(sock)));
      sock.once('error', reject);
    });
  }

  constructor(sock) {
    this.sock = sock;
    this.buf = '';
    this.waiters = [];
    this.lines = [];
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + 1);
        const w = this.waiters.shift();
        if (w) w(line); else this.lines.push(line);
      }
    });
  }

  nextLine(timeoutMs = 15000) {
    if (this.lines.length) return Promise.resolve(this.lines.shift());
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout waiting for a response line')), timeoutMs);
      this.waiters.push((l) => { clearTimeout(t); resolve(l); });
    });
  }

  writeRaw(data) { this.sock.write(data); }

  async request(line) {
    this.sock.write(line + '\n');
    return this.nextLine();
  }

  close() { this.sock.destroy(); }
}
