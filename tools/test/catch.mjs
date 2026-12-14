/**
 * Booster return / landing burn / chopstick catch sequence checks (all tSep).
 */
import assert from 'node:assert/strict';
import {
  startServer, launchBrowser, collectLogs, waitReady, assertNoLogs, makeSuite
} from './lib.mjs';

const suite = makeSuite('catch');
const ownServer = process.env.STARSHIP_URL ? null : await startServer();
const url = process.env.STARSHIP_URL || ownServer.url;
const browser = await launchBrowser();

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const logs = collectLogs(page);
  await page.goto(url, { waitUntil: 'load' });
  await waitReady(page);

  async function seekState(t, sep) {
    if (sep != null) await page.evaluate((s) => window.__sim.sim.setSeparationTime(s), sep);
    await page.evaluate((tt) => {
      const { sim } = window.__sim;
      sim.playing = false; sim.setCinematic(true); sim.target = 'ship'; sim.seek(tt);
    }, t);
    await page.waitForTimeout(420);
    return page.evaluate(() => {
      const { sim, simulator } = window.__sim;
      const v = window.__view;
      const b = simulator.rocket.booster;
      const q = b.quaternion;
      const rot = 2 * Math.atan2(q.z, q.w) * 180 / Math.PI;
      return {
        t: sim.t, tSep: sim.tSep, tSeco: sim.tSeco,
        bpos: b.position.toArray(),
        rot: ((rot % 360) + 360) % 360,
        carriageY: simulator.complex.carriage.position.y,
        armL: simulator.complex.armL.rotation.y,
        armR: simulator.complex.armR.rotation.y,
        cap: document.getElementById('capTitle').textContent,
        kicker: document.getElementById('capKicker').textContent,
        phase: document.getElementById('phaseZh').textContent,
        cntB: v.cntB, cntS: v.cntS, stacked: v.stacked,
        bAlt: v.boostAlt, bV: v.boostV
      };
    });
  }

  await suite.test('sep=100: boostback burn (centre 3) -> landing burn -> catch at tSep+102', async () => {
    const sep = 100;
    const bb = await seekState(sep + 10);
    assert.equal(bb.cntB, 3, 'boostback centre 3 engines');
    assert.ok(bb.bV > 1000 && bb.bV < 2000, `physical boostback deceleration velocity ${bb.bV}`);
    const bbEnd = await seekState(sep + 20.6);
    assert.ok(bbEnd.bV < 400, `boostback nearly done by tSep+20.6: v=${bbEnd.bV}`);

    const lb = await seekState(sep + 90);
    assert.equal(lb.cntB, 3, 'landing burn centre 3 engines');
    assert.equal(lb.stacked, false);

    const pre = await seekState(sep + 99.5);
    assert.ok(Math.abs(pre.armL) > 0.15 && Math.abs(pre.armR) > 0.15, `arms still open before catch: ${pre.armL},${pre.armR}`);
    assert.ok(Math.abs(pre.carriageY - 72) < 0.2, `carriage at 72 m: ${pre.carriageY}`);
    assert.ok(pre.bpos[1] > 18.1, `booster still descending: y=${pre.bpos[1]}`);
    assert.equal(pre.cap, '助推器返场 · 着陆点火');

    const at102 = await seekState(sep + 102.05);
    assert.ok(Math.hypot(at102.bpos[0], at102.bpos[1] - 18, at102.bpos[2]) < 0.05, `caught base ${at102.bpos}`);
    assert.ok(at102.rot < 1 || at102.rot > 359, `booster upright rot ${at102.rot}`);
    assert.equal(at102.kicker, 'CINEMATIC SHOT 10 / 10');

    const closed = await seekState(sep + 103.4);
    assert.ok(Math.abs(closed.armL) < 0.01 && Math.abs(closed.armR) < 0.01, `arms closed ${closed.armL},${closed.armR}`);
    assert.ok(Math.abs(closed.carriageY - 72) < 0.2);
    assert.equal(closed.cap, '筷子捕获 · 回收成功');
    assert.equal(closed.phase, '二级上升'); // phase stays ship after boostback (documented)
  });

  await suite.test('sep=85 and sep=125: catch works and SECO ordering matches config', async () => {
    for (const sep of [85, 125]) {
      const st = await seekState(sep + 103.4, sep);
      assert.equal(st.tSep, sep);
      assert.equal(st.tSeco, Math.min(222, sep + 112));
      assert.ok(Math.hypot(st.bpos[0], st.bpos[1] - 18, st.bpos[2]) < 0.05, `sep=${sep} base ${st.bpos}`);
      assert.ok(Math.abs(st.armL) < 0.01 && Math.abs(st.armR) < 0.01, `sep=${sep} arms closed`);
      assert.equal(st.cap, '筷子捕获 · 回收成功');
      const pre = await seekState(sep + 90, sep);
      assert.ok(pre.bpos[1] > 18, `sep=${sep} still above pad at landing burn`);
    }
  });

  assertNoLogs(logs, 'catch');
  await ctx.close();
} finally {
  await browser.close();
  if (ownServer) ownServer.stop();
}

suite.finish();
