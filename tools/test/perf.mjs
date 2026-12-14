/**
 * Frame-rate survey (informational + lenient pass/fail):
 *  1440×900 DPR1 / DPR2, mobile 390×844 DPR3 touch, quality tiers.
 * Run with `npm run test:perf`.
 */
import assert from 'node:assert/strict';
import {
  startServer, launchBrowser, collectLogs, waitReady, assertNoLogs, makeSuite
} from './lib.mjs';

const suite = makeSuite('perf');
const ownServer = process.env.STARSHIP_URL ? null : await startServer();
const url = process.env.STARSHIP_URL || ownServer.url;
const browser = await launchBrowser();

async function measure(page, label, setup, ms = 1600, arg = undefined) {
  if (setup) await page.evaluate(setup, arg);
  await page.waitForTimeout(300);
  const r = await page.evaluate(async (dur) => {
    let frames = 0;
    const t0 = performance.now();
    await new Promise(res => {
      function tick() { frames++; if (performance.now() - t0 < dur) requestAnimationFrame(tick); else res(); }
      requestAnimationFrame(tick);
    });
    const el = (performance.now() - t0) / 1000;
    return { fps: +(frames / el).toFixed(1), frames };
  }, ms);
  console.log(`    ${label.padEnd(34)} ${r.fps} fps (${r.frames} frames)`);
  return r.fps;
}

try {
  // --- desktop DPR1 ---
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'zh-CN' });
    const page = await ctx.newPage();
    const logs = collectLogs(page);
    await page.goto(url, { waitUntil: 'load' });
    await waitReady(page);

    const fps = {};
    await suite.test('1440×900 DPR1: HIGH/MED/LOW at liftoff (t=2.4)', async () => {
      fps.high = await measure(page, 'DPR1 HIGH liftoff', () => {
        const { sim, simulator } = window.__sim;
        simulator.setQuality('high', false);
        sim.playing = false; sim.setCinematic(true); sim.target = 'ship'; sim.seek(2.4);
      });
      fps.medium = await measure(page, 'DPR1 MED liftoff', () => {
        const { sim, simulator } = window.__sim;
        simulator.setQuality('medium', false);
        sim.seek(2.4);
      });
      fps.low = await measure(page, 'DPR1 LOW liftoff', () => {
        const { sim, simulator } = window.__sim;
        simulator.setQuality('low', false);
        sim.seek(2.4);
      });
      const ascent = await measure(page, 'DPR1 HIGH ascent (t=20)', () => {
        const { sim, simulator } = window.__sim;
        simulator.setQuality('high', false);
        sim.seek(20);
      });
      const staging = await measure(page, 'DPR1 HIGH boostback (t=111)', () => {
        const { sim, simulator } = window.__sim;
        simulator.setQuality('high', false);
        sim.seek(111);
      });
      fps.ascent = ascent;
      fps.staging = staging;
      for (const [k, v] of Object.entries(fps)) assert.ok(v > 20, `${k} fps too low: ${v}`);
    });
    assertNoLogs(logs, 'perf DPR1');
    await ctx.close();
  }

  // --- desktop DPR2 ---
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'zh-CN' });
    const page = await ctx.newPage();
    const logs = collectLogs(page);
    await page.goto(url, { waitUntil: 'load' });
    await waitReady(page);
    await suite.test('1440×900 DPR2: HIGH/MED/LOW at liftoff (t=2.4)', async () => {
      for (const q of ['high', 'medium', 'low']) {
        const v = await measure(page, `DPR2 ${q.toUpperCase()} liftoff`, (qq) => {
          const { sim, simulator } = window.__sim;
          simulator.setQuality(qq, false);
          sim.playing = false; sim.setCinematic(true); sim.target = 'ship'; sim.seek(2.4);
        }, 1600, q);
        assert.ok(v > 15, `DPR2 ${q} fps too low: ${v}`);
      }
    });
    assertNoLogs(logs, 'perf DPR2');
    await ctx.close();
  }

  // --- mobile ---
  {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, locale: 'zh-CN'
    });
    const page = await ctx.newPage();
    const logs = collectLogs(page);
    await page.goto(url, { waitUntil: 'load' });
    await waitReady(page);
    await suite.test('mobile 390×844 DPR3 touch (default MED) liftoff', async () => {
      const info = await page.evaluate(() => ({ q: window.__sim.sim.quality, dpr: window.__sim.simulator.pixelRatio }));
      assert.equal(info.q, 'medium');
      const v = await measure(page, 'mobile MED liftoff', () => {
        const { sim } = window.__sim;
        sim.playing = false; sim.setCinematic(true); sim.target = 'ship'; sim.seek(2.4);
      });
      assert.ok(v > 12, `mobile fps too low: ${v}`);
    });
    assertNoLogs(logs, 'perf mobile');
    await ctx.close();
  }
} finally {
  await browser.close();
  if (ownServer) ownServer.stop();
}

suite.finish();
