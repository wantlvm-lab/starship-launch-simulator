/**
 * Frame-difference flicker scan (catches z-fighting / boiling textures).
 * Samples the rendered canvas at a downscaled resolution and counts pixels
 * whose temporal second difference exceeds a luminance threshold.  Camera
 * blend windows between shots are excluded (smooth cross-fades are expected).
 */
import assert from 'node:assert/strict';
import {
  startServer, launchBrowser, collectLogs, waitReady, assertNoLogs, makeSuite
} from './lib.mjs';

const suite = makeSuite('flicker');
const ownServer = process.env.STARSHIP_URL ? null : await startServer();
const url = process.env.STARSHIP_URL || ownServer.url;
const browser = await launchBrowser();
const FPS = Number(process.env.FLICKER_FPS || 60);

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const logs = collectLogs(page);
  await page.goto(url, { waitUntil: 'load' });
  await waitReady(page);

  await suite.test('shoreline window around t=15.42 (1/60 s): no z-fighting spike', async () => {
    const res = await page.evaluate(() => {
      const { sim, simulator } = window.__sim;
      sim.playing = false; sim.setCinematic(true);
      const cv = simulator.canvas;
      const W = 640, H = 400;
      const c2 = document.createElement('canvas'); c2.width = W; c2.height = H;
      const ctx = c2.getContext('2d', { willReadFrequently: true });
      const grab = (t) => {
        sim.seek(t); simulator.update(0.001);
        ctx.drawImage(cv, 0, 0, W, H);
        const d = ctx.getImageData(0, 0, W, H).data;
        const lum = new Float32Array(W * H);
        for (let i = 0; i < W * H; i++) lum[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1;
        return lum;
      };
      const dt = 1 / 60;
      let p2 = null, p1 = null, max = 0, maxT = 0, sum = 0, n = 0;
      for (let t = 15.3; t <= 15.65; t += dt) {
        const cur = grab(t);
        if (p2 && p1) {
          let c = 0;
          for (let p = 0; p < W * H; p++) if (Math.abs(p2[p] - 2 * p1[p] + cur[p]) > 10) c++;
          if (c > max) { max = c; maxT = t; }
          sum += c; n++;
        }
        p2 = p1; p1 = cur;
      }
      return { max, maxT: +maxT.toFixed(2), avg: +(sum / n).toFixed(1) };
    });
    console.log('    t=15.3..15.65 peak', res.max, 'at', res.maxT, 'avg', res.avg);
    assert.ok(res.max < 5000, `frame-diff spike ${res.max} at t=${res.maxT} (was 33,987 before the z-fighting fix; ~1,800 without terrain props)`);
  });

  await suite.test('orbit flicker scan (T+8→T+52, T+52→T+98), camera-blend windows excluded', async () => {
    const ranges = [[8, 52], [52, 98]];
    const exclude = [[7.5, 8.6], [49.9, 51.7], [92.4, 93.4]];
    const res = await page.evaluate(({ ranges, exclude, fps }) => {
      const { sim, simulator } = window.__sim;
      sim.playing = false; sim.setCinematic(true);
      const cv = simulator.canvas;
      const W = 320, H = 200;
      const c2 = document.createElement('canvas'); c2.width = W; c2.height = H;
      const ctx = c2.getContext('2d', { willReadFrequently: true });
      const grab = (t) => {
        sim.seek(t); simulator.update(0.001);
        ctx.drawImage(cv, 0, 0, W, H);
        const d = ctx.getImageData(0, 0, W, H).data;
        const lum = new Float32Array(W * H);
        for (let i = 0; i < W * H; i++) lum[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1;
        return lum;
      };
      const dt = 1 / fps;
      const out = [];
      for (const [t0, t1] of ranges) {
        let p2 = null, p1 = null;
        for (let t = t0; t <= t1 + 1e-9; t += dt) {
          const cur = grab(t);
          if (p2 && p1) {
            let c = 0;
            for (let p = 0; p < W * H; p++) if (Math.abs(p2[p] - 2 * p1[p] + cur[p]) > 10) c++;
            const excluded = exclude.some(([a, b]) => t >= a && t <= b);
            out.push({ t: +t.toFixed(2), n: c, excluded });
          }
          p2 = p1; p1 = cur;
        }
      }
      const valid = out.filter(o => !o.excluded);
      const peak = valid.reduce((m, o) => o.n > m.n ? o : m, { t: 0, n: 0 });
      const spikes = valid.filter(o => o.n > 2000).slice(0, 20);
      const excludedPeak = out.filter(o => o.excluded).reduce((m, o) => Math.max(m, o.n), 0);
      return { frames: out.length, peak, spikes, excludedPeak };
    }, { ranges, exclude, fps: FPS });
    console.log(`    ${res.frames} frames (${FPS} fps) — peak ${res.peak.n} px at t=${res.peak.t}, excluded-blend peak ${res.excludedPeak}`);
    if (res.spikes.length) console.log('    spikes:', JSON.stringify(res.spikes));
    assert.equal(res.spikes.length, 0, `found ${res.spikes.length} frames with >2000 flicker pixels`);
    assert.ok(res.peak.n < 2000, `peak ${res.peak.n} at t=${res.peak.t}`);
  });

  assertNoLogs(logs, 'flicker');
  await ctx.close();
} finally {
  await browser.close();
  if (ownServer) ownServer.stop();
}

suite.finish();
