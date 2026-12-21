// A fake PCSX2 Pine IPC server implementing the commands used by pine-client.ts,
// following the wire format of PCSX2/pcsx2/PINE.cpp. It can listen on a TCP
// port (what PCSX2 does on Windows) and/or a Unix socket (what it does on Linux).
import * as fs from 'node:fs';
import * as net from 'node:net';

const OK = 0x00;
const FAIL = 0xff;

export class FakePine {
  constructor() {
    this.mem = new Map(); // sparse byte memory
    this.title = 'FAKE GAME: THE TEST';
    this.id = 'SLUS-99999';
    this.uuid = '0badf00d';
    this.gameVersion = '1.01';
    this.version = 'PCSX2 Nightly - v2.7.0 (fake)';
    this.status = 0; // running
    this.savedSlots = [];
    this.loadedSlots = [];
    this.servers = [];
    // Seed some memory: a string and a byte ramp.
    const s = Buffer.from('Hello from Pine!\0', 'ascii');
    for (let i = 0; i < s.length; i++) this.mem.set(0x00200000 + i, s[i]);
    for (let i = 0; i < 64; i++) this.mem.set(0x00200100 + i, (i * 5 + 1) & 0xff);
  }

  read8(a) { return this.mem.get(a >>> 0) ?? 0; }
  write8(a, v) { this.mem.set(a >>> 0, v & 0xff); }

  handle(cmd) {
    const op = cmd[0];
    const addr = cmd.length >= 5 ? cmd.readUInt32LE(1) : 0;
    const str = (s) => {
      const b = Buffer.from(s + '\0', 'utf8');
      const len = Buffer.alloc(4); len.writeUInt32LE(b.length);
      return Buffer.concat([Buffer.from([OK]), len, b]);
    };
    switch (op) {
      case 0x00: return Buffer.from([OK, this.read8(addr)]);
      case 0x01: { const b = Buffer.alloc(3); b[0] = OK; for (let i = 0; i < 2; i++) b[1 + i] = this.read8(addr + i); return b; }
      case 0x02: { const b = Buffer.alloc(5); b[0] = OK; for (let i = 0; i < 4; i++) b[1 + i] = this.read8(addr + i); return b; }
      case 0x03: { const b = Buffer.alloc(9); b[0] = OK; for (let i = 0; i < 8; i++) b[1 + i] = this.read8(addr + i); return b; }
      case 0x04: this.write8(addr, cmd[5]); return Buffer.from([OK]);
      case 0x05: for (let i = 0; i < 2; i++) this.write8(addr + i, cmd[5 + i]); return Buffer.from([OK]);
      case 0x06: for (let i = 0; i < 4; i++) this.write8(addr + i, cmd[5 + i]); return Buffer.from([OK]);
      case 0x07: for (let i = 0; i < 8; i++) this.write8(addr + i, cmd[5 + i]); return Buffer.from([OK]);
      case 0x08: return str(this.version);
      case 0x09: this.savedSlots.push(cmd[1]); return Buffer.from([OK]);
      case 0x0a: if (cmd[1] === 7) return Buffer.from([FAIL]); this.loadedSlots.push(cmd[1]); return Buffer.from([OK]);
      case 0x0b: return str(this.title);
      case 0x0c: return str(this.id);
      case 0x0d: return str(this.uuid);
      case 0x0e: return str(this.gameVersion);
      case 0x0f: { const b = Buffer.alloc(5); b[0] = OK; b.writeUInt32LE(this.status, 1); return b; }
      default: return Buffer.from([FAIL]);
    }
  }

  onConnection(sock) {
    let acc = Buffer.alloc(0);
    sock.on('data', (d) => {
      acc = Buffer.concat([acc, d]);
      while (acc.length >= 4) {
        const size = acc.readUInt32LE(0);
        if (acc.length < size) break;
        const cmd = acc.subarray(4, size);
        acc = acc.subarray(size);
        const reply = this.handle(cmd);
        const hdr = Buffer.alloc(4); hdr.writeUInt32LE(reply.length + 4);
        sock.write(Buffer.concat([hdr, reply]));
      }
    });
    sock.on('error', () => {});
  }

  listenTcp(port) {
    return new Promise((resolve) => {
      const srv = net.createServer((s) => this.onConnection(s));
      srv.listen(port, '127.0.0.1', () => resolve());
      this.servers.push(srv);
    });
  }

  listenUnix(path) {
    try { fs.unlinkSync(path); } catch {}
    return new Promise((resolve) => {
      const srv = net.createServer((s) => this.onConnection(s));
      srv.listen(path, () => resolve());
      this.servers.push(srv);
    });
  }

  close() {
    return Promise.all(this.servers.map((s) => new Promise((r) => s.close(() => r()))));
  }
}
