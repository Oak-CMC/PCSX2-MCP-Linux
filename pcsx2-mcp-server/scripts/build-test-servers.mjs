#!/usr/bin/env node
// Builds everything the differential test suite needs:
//   1. The two fake-backed DebugServer binaries (original + Linux port) via CMake.
//   2. The unmodified original MCP server (test/reference/original) via tsc.
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const harness = path.resolve(root, '..', 'tests', 'debugserver');
const buildDir = process.env.DS_BUILD_DIR || path.join(harness, 'build');

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) {
    console.error(`\n${cmd} ${args.join(' ')} failed (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
}

const generator = spawnSync('ninja', ['--version']).status === 0 ? ['-G', 'Ninja'] : [];
run('cmake', ['-S', harness, '-B', buildDir, ...generator, '-DCMAKE_BUILD_TYPE=RelWithDebInfo']);
run('cmake', ['--build', buildDir, '--parallel']);
run(process.execPath, [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', path.join(root, 'test', 'reference', 'original', 'tsconfig.json')]);
console.log(`Test servers ready in ${buildDir}`);
