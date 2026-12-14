/** Shared helpers for the headless Playwright test suite (tools/test). */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Import Playwright from the local project or the global Homebrew install. */
export function loadPlaywright() {
  const candidates = [
    import.meta.url,
    '/opt/homebrew/lib/node_modules/',
    '/usr/local/lib/node_modules/'
  ];
  for (const base of candidates) {
    try { return createRequire(base)('playwright'); } catch (e) { /* try next */ }
  }
  throw new Error('Playwright not found. Install it globally (npm i -g playwright) or locally.');
}

export const CHROME_ARGS = [
  '--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'
];

export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Start the zero-dependency static server on a free port. */
export async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs', String(port), ROOT], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('server start timeout')), 8000);
    child.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes(`127.0.0.1:${port}`)) { clearTimeout(timer); resolve(); }
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => { if (code !== 0) reject(new Error('server exited ' + code)); });
  });
  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    stop() { try { child.kill('SIGTERM'); } catch (e) { /* ignore */ } }
  };
}

export async function launchBrowser() {
  const { chromium } = loadPlaywright();
  return chromium.launch({ args: CHROME_ARGS });
}

export function fileUrl(rel = 'starship-launch-simulator.html') {
  return pathToFileURL(path.join(ROOT, rel)).href;
}

export function collectLogs(page) {
  const logs = [];
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
  });
  return logs;
}

export async function waitReady(page, timeout = 60000) {
  await page.waitForFunction(() => window.__sim && window.__sim.ready, null, { timeout });
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    const boot = document.getElementById('boot');
    if (boot) boot.style.display = 'none';
  });
}

export function assertNoLogs(logs, label = 'console') {
  if (logs.length) {
    throw new Error(`${label} reported errors/warnings:\n` + logs.join('\n'));
  }
}

/** Tiny test runner: collects named checks, prints ✓ / ✗, sets exit code. */
export function makeSuite(name) {
  const failures = [];
  let passed = 0;
  async function test(label, fn) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${label}`);
    } catch (err) {
      failures.push({ label, err });
      console.log(`  ✗ ${label}\n    ${String(err && err.message || err).split('\n').join('\n    ')}`);
    }
  }
  function finish() {
    console.log(`\n${name}: ${passed} passed, ${failures.length} failed`);
    if (failures.length) {
      process.exitCode = 1;
    }
  }
  return { test, finish, failures };
}
