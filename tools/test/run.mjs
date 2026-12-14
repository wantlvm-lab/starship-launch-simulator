#!/usr/bin/env node
/**
 * Test runner: starts the static server once, runs every test file in
 * tools/test/ in sequence, and stops the server.
 *   node tools/test/run.mjs            # full suite (unit + browser)
 *   node tools/test/run.mjs unit catch # selected suites
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, ROOT } from './lib.mjs';

const ALL = [
  ['unit', 'unit.mjs'],
  ['regression', 'regression.mjs'],
  ['i18n', 'i18n.mjs'],
  ['catch', 'catch.mjs'],
  ['flicker', 'flicker.mjs'],
  ['standalone', 'standalone.mjs'],
  ['perf', 'perf.mjs']
];
const pick = process.argv.slice(2).filter(a => !a.startsWith('-'));
const selected = pick.length ? ALL.filter(([n]) => pick.includes(n)) : ALL;

const server = await startServer();
console.log(`server ${server.url}`);
const failed = [];
try {
  for (const [name, file] of selected) {
    console.log(`\n=== ${name} ===`);
    const res = spawnSync(process.execPath, [path.join(ROOT, 'tools/test', file)], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, STARSHIP_URL: server.url }
    });
    if (res.status !== 0) failed.push(name);
  }
} finally {
  server.stop();
}
console.log('\n==============================');
if (failed.length) {
  console.log('FAILED:', failed.join(', '));
  process.exit(1);
} else {
  console.log(`ALL PASSED (${selected.map(s => s[0]).join(', ')})`);
}
