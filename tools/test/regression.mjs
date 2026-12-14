/**
 * Full browser regression pass (headless Chromium + WebGL):
 * early static opening, 10 cinematic shots, tSep 85/100/125 continuity & catch,
 * transport/speeds/reverse, 6 manual views, 3 quality tiers, manual engines &
 * arms, screenshot API, mobile drawer / compact defaults. Zero console errors.
 */
import assert from 'node:assert/strict';
import {
  startServer, launchBrowser, collectLogs, waitReady, assertNoLogs, makeSuite
} from './lib.mjs';

const suite = makeSuite('regression');
const ownServer = process.env.STARSHIP_URL ? null : await startServer();
const url = process.env.STARSHIP_URL || ownServer.url;
const browser = await launchBrowser();

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const logs = collectLogs(page);
  await page.goto(url, { waitUntil: 'load' });
  await waitReady(page);

  const seekCine = async (t) => {
    await page.evaluate((tt) => {
      const { sim } = window.__sim;
      sim.playing = false; sim.setCinematic(true); sim.target = 'ship'; sim.seek(tt);
    }, t);
    await page.waitForTimeout(520);
  };

  await suite.test('opening 20 s: static establish camera + frozen ocean', async () => {
    for (const t of [-30, -25, -20, -15, -10.2]) {
      await seekCine(t);
      const st = await page.evaluate(() => {
        const { simulator } = window.__sim;
        return {
          cam: simulator.camera.position.toArray(),
          fov: simulator.camera.fov,
          oceanT: simulator.env.oceanUniforms.uTime.value
        };
      });
      assert.ok(Math.abs(st.cam[0] - 92) < 0.02 && Math.abs(st.cam[1] - 28) < 0.02 && Math.abs(st.cam[2] - 150) < 0.02,
        `t=${t}: camera ${JSON.stringify(st.cam)}`);
      assert.ok(Math.abs(st.fov - 45) < 0.01, `t=${t}: fov ${st.fov}`);
      assert.equal(st.oceanT, -10, `t=${t}: ocean uTime should stay frozen at -10`);
    }
  });

  await suite.test('10 cinematic shots with correct captions', async () => {
    const cases = [
      [-22, 1, '发射场全景'],
      [-6.5, 2, '机械臂待命与释放'],
      [-2.6, 3, '33 台猛禽点火'],
      [2.2, 4, '起飞 · 水汽与烈焰'],
      [20, 5, '上升追踪'],
      [60, 6, '高空飞行'],
      [98, 7, '级间热分离'],
      [110, 8, '助推器返航点火'],
      [140, 9, '星舰二级飞行'],
      [195, 10, '助推器返场 · 着陆点火'],
      [204, 10, '筷子捕获 · 回收成功']
    ];
    for (const [t, num, title] of cases) {
      await seekCine(t);
      const info = await page.evaluate(() => ({
        kicker: document.getElementById('capKicker').textContent,
        title: document.getElementById('capTitle').textContent,
        cam: window.__sim.simulator.camera.position.toArray(),
        fov: window.__sim.simulator.camera.fov
      }));
      assert.equal(info.kicker, `CINEMATIC SHOT ${String(num).padStart(2, '0')} / 10`, `t=${t}: kicker ${info.kicker}`);
      assert.equal(info.title, title, `t=${t}: caption ${info.title}`);
      assert.ok(info.cam.every(Number.isFinite) && info.fov > 20 && info.fov < 70, `t=${t}: camera invalid`);
    }
  });

  await suite.test('separation 85 / 100 / 125: continuity, catch hold, arms closed at 72 m', async () => {
    for (const sep of [85, 100, 125]) {
      const cont = await page.evaluate((s) => {
        const { sim } = window.__sim;
        sim.setSeparationTime(s);
        const tr = sim.trajectory;
        let prev = null, maxStep = 0, minGap = Infinity;
        for (let t = s - 0.2; t <= s + 0.3; t += 0.05) {
          const vp = tr.visualPose(t);
          const gap = Math.hypot(vp.ship.x - vp.booster.x, vp.ship.y - vp.booster.y);
          minGap = Math.min(minGap, gap);
          if (prev) maxStep = Math.max(maxStep, Math.hypot(vp.ship.x - prev.ship.x, vp.ship.y - prev.ship.y),
            Math.hypot(vp.booster.x - prev.booster.x, vp.booster.y - prev.booster.y));
          prev = vp;
        }
        const end = tr.sample(240).booster;
        return { maxStep, minGap, tSeco: sim.tSeco, end: { alt: end.alt, dr: end.dr, v: end.v } };
      }, sep);
      assert.ok(cont.maxStep < 5.5, `sep ${sep}: maxStep ${cont.maxStep}`);
      assert.ok(cont.minGap >= 72.0, `sep ${sep}: minGap ${cont.minGap}`);
      assert.equal(cont.tSeco, Math.min(222, sep + 112));
      assert.ok(Math.abs(cont.end.alt) < 1e-6 && Math.abs(cont.end.dr) < 1e-6 && cont.end.v < 1);

      await page.evaluate((s) => {
        const { sim } = window.__sim;
        sim.playing = false; sim.setCinematic(true); sim.target = 'ship';
        sim.seek(s + 103.4);
      }, sep);
      await page.waitForTimeout(420);
      const st = await page.evaluate(() => {
        const { simulator, sim } = window.__sim;
        return {
          bpos: simulator.rocket.booster.position.toArray(),
          carriageY: simulator.complex.carriage.position.y,
          armL: simulator.complex.armL.rotation.y,
          armR: simulator.complex.armR.rotation.y,
          cap: document.getElementById('capTitle').textContent,
          t: sim.t
        };
      });
      assert.ok(Math.hypot(st.bpos[0], st.bpos[1] - 18, st.bpos[2]) < 0.05, `sep ${sep}: booster at ${st.bpos}`);
      assert.ok(Math.abs(st.carriageY - 72) < 0.3, `sep ${sep}: carriage ${st.carriageY}`);
      assert.ok(Math.abs(st.armL) < 0.01 && Math.abs(st.armR) < 0.01, `sep ${sep}: arms ${st.armL},${st.armR}`);
      assert.equal(st.cap, '筷子捕获 · 回收成功', `sep ${sep}: caption ${st.cap}`);
    }
    await page.evaluate(() => {
      const { sim } = window.__sim;
      // configure through the real slider input path
      const el = document.getElementById('sepRange');
      el.value = '115';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await page.evaluate(() => window.__sim.sim.tSep), 115);
    await page.evaluate(() => {
      const { sim } = window.__sim;
      sim.setSeparationTime(100);
    });
  });

  await suite.test('transport: play/pause, 7×/10× speeds, reverse, reset', async () => {
    await page.evaluate(() => { const { sim } = window.__sim; sim.reset({ keepQuality: true, autoplay: false }); });
    await page.waitForTimeout(150);
    for (const sp of [0.25, 0.5, 1, 2, 5, 7, 10]) {
      const txt = await page.evaluate((s) => {
        const b = document.querySelector(`#speedSeg button[data-speed="${s}"]`);
        b.click();
        return { speed: window.__sim.sim.speed, label: b.textContent };
      }, sp);
      assert.equal(txt.speed, sp);
      assert.equal(txt.label, `${sp}×`);
    }
    await page.evaluate(() => {
      const { sim } = window.__sim;
      sim.setSpeed(7); sim.seek(0); sim.setDirection(1); sim.playing = true;
    });
    await page.waitForTimeout(450);
    const tFast = await page.evaluate(() => window.__sim.sim.t);
    assert.ok(tFast > 1.2, `7× should advance faster than realtime, got t=${tFast}`);
    await page.evaluate(() => { const { sim } = window.__sim; sim.setSpeed(10); sim.seek(0); });
    await page.waitForTimeout(450);
    const tFaster = await page.evaluate(() => window.__sim.sim.t);
    assert.ok(tFaster > 1.8, `10× should advance faster, got t=${tFaster}`);
    await page.evaluate(() => { const { sim } = window.__sim; sim.pause(); sim.setDirection(1); sim.setSpeed(1); sim.seek(50); sim.playing = true; });
    await page.waitForTimeout(200);
    await page.evaluate(() => { window.__sim.sim.toggleReverse(); });
    await page.waitForTimeout(350);
    const rev = await page.evaluate(() => ({ dir: window.__sim.sim.direction, t: window.__sim.sim.t, playing: window.__sim.sim.playing }));
    assert.equal(rev.dir, -1);
    assert.ok(rev.t < 50.5, `reverse playback should move time backwards, got ${rev.t}`);
    await page.evaluate(() => { window.__sim.sim.pause(); document.getElementById('btnReset').click(); });
    await page.waitForTimeout(200);
    const reset = await page.evaluate(() => {
      const { sim } = window.__sim;
      return { t: sim.t, playing: sim.playing, speed: sim.speed, sep: sim.tSep, cinematic: sim.cinematic };
    });
    assert.equal(reset.t, -30); assert.equal(reset.playing, false); assert.equal(reset.speed, 1);
    assert.equal(reset.sep, 100); assert.equal(reset.cinematic, true);
  });

  await suite.test('6 manual camera views switch and frame', async () => {
    await page.evaluate(() => { const { sim } = window.__sim; sim.playing = false; sim.setCinematic(true); sim.seek(4); });
    await page.waitForTimeout(250);
    for (const view of ['wide', 'engines', 'arms', 'ground', 'chase', 'free']) {
      await page.evaluate((v) => {
        document.querySelector(`.cam-btn[data-view="${v}"]`).click();
        window.__sim.sim.seek(4.2);
      }, view);
      await page.waitForTimeout(1250);
      const info = await page.evaluate((v) => {
        const { sim, simulator } = window.__sim;
        return {
          cinematic: sim.cinematic, mode: sim.cameraMode,
          cam: simulator.camera.position.toArray(),
          kicker: document.getElementById('capKicker').textContent,
          on: document.querySelector(`.cam-btn[data-view="${v}"]`).classList.contains('on'),
          freeControls: simulator.director.controls.enabled
        };
      }, view);
      assert.equal(info.cinematic, false, view);
      assert.equal(info.mode, view);
      assert.ok(info.cam.every(Number.isFinite));
      assert.ok(info.kicker.startsWith('MANUAL CAMERA'), `${view}: ${info.kicker}`);
      assert.ok(info.on, `${view}: button should be active`);
      assert.equal(info.freeControls, view === 'free', `${view}: orbit controls`);
    }
    await page.evaluate(() => { const { sim } = window.__sim; sim.setCinematic(true); sim.seek(-20); });
  });

  await suite.test('quality tiers HIGH / MED / LOW affect postfx & pixel ratio', async () => {
    for (const q of ['high', 'medium', 'low']) {
      const info = await page.evaluate((qq) => {
        document.querySelector(`#qualitySeg button[data-q="${qq}"]`).click();
        const { sim, simulator } = window.__sim;
        return {
          quality: sim.quality,
          bloom: simulator.postfx.bloomPass.enabled,
          heat: simulator.postfx.heatPass.enabled,
          shadow: simulator.env.sunLight.castShadow,
          dpr: simulator.pixelRatio
        };
      }, q);
      assert.equal(info.quality, q);
      assert.equal(info.bloom, q !== 'low');
      assert.equal(info.heat, q !== 'low');
      assert.equal(info.shadow, q !== 'low');
      assert.ok(info.dpr <= (q === 'low' ? 1 : q === 'medium' ? 1.25 : 1.5));
    }
    await page.evaluate(() => document.querySelector('#qualitySeg button[data-q="high"]').click());
  });

  await suite.test('manual engine & arm controls', async () => {
    const info = await page.evaluate(async () => {
      const { sim } = window.__sim;
      sim.reset({ keepQuality: true, autoplay: false });
      sim.seek(1);
      document.querySelector('#engineModeSeg button[data-mode="manual"]').click();
      const manual = sim.engineMode;
      document.querySelector('.eng-dot[data-group="booster"][data-i="0"]').click();
      const target0 = sim.manualTargets.booster[0];
      document.getElementById('engAllOn').click();
      const allOn = Array.from(sim.manualTargets.booster).every(v => v === 1);
      document.getElementById('engAllOff').click();
      const allOff = Array.from(sim.manualTargets.booster).every(v => v === 0);
      document.querySelector('#engineGroupSeg button[data-group="ship"]').click();
      const shipVisible = [...document.querySelectorAll('.eng-dot')].filter(b => b.style.display !== 'none' && b.dataset.group === 'ship').length;
      document.querySelector('#engineModeSeg button[data-mode="auto"]').click();

      document.querySelector('#armModeSeg button[data-mode="manual"]').click();
      const armMode = sim.armMode;
      const r = document.getElementById('armLRange');
      r.value = '50'; r.dispatchEvent(new Event('input', { bubbles: true }));
      const left = sim.armManual.left;
      document.querySelector('#armModeSeg button[data-mode="auto"]').click();
      return { manual, target0, allOn, allOff, shipVisible, auto: sim.engineMode, armMode, left, armAuto: sim.armMode };
    });
    assert.equal(info.manual, 'manual');
    assert.equal(info.target0, 1);
    assert.ok(info.allOn && info.allOff);
    assert.equal(info.shipVisible, 6);
    assert.equal(info.auto, 'auto');
    assert.equal(info.armMode, 'manual');
    assert.ok(Math.abs(info.left - 0.5) < 1e-6);
    assert.equal(info.armAuto, 'auto');
  });

  await suite.test('screenshot API returns a PNG data URL', async () => {
    const res = await page.evaluate(() => {
      const url = window.__sim.simulator.captureDataURL();
      return { head: url.slice(0, 22), len: url.length };
    });
    assert.ok(res.head.startsWith('data:image/png;base64,'));
    assert.ok(res.len > 50000, `png data url too small: ${res.len}`);
  });

  await suite.test('GLB articulated nodes present (flaps, grid fins, nozzles)', async () => {
    const parts = await page.evaluate(() => {
      const r = window.__sim.simulator.rocket;
      return { ship: Object.keys(r.shipParts).sort(), booster: Object.keys(r.boosterParts).sort() };
    });
    assert.deepEqual(parts.ship, ['flap-aft-l', 'flap-aft-r', 'flap-fwd-l', 'flap-fwd-r']);
    assert.deepEqual(parts.booster, ['fin-nx', 'fin-ny', 'fin-px', 'nozzle-c0', 'nozzle-c1', 'nozzle-c2']);
  });

  await suite.test('coastal props + ocean foam assets are loaded', async () => {
    const res = await page.evaluate(() => {
      const s = window.__sim.simulator;
      const props = s.assets.coast.props;
      return {
        models: ['coastLine', 'coastCliff', 'coastRocks'].map(k => !!(s.assets.models[k] && s.assets.models[k].attributes)),
        foam: !!(s.env.oceanUniforms.uFoam.value && s.env.oceanUniforms.uFoam.value.image),
        props: ['line', 'cliff', 'rocks'].map(k => !!(props[k].diffuse && props[k].normal && props[k].rough))
      };
    });
    assert.ok(res.models.every(Boolean), 'coast GLB geometries');
    assert.ok(res.props.every(Boolean), 'coast PBR textures');
    assert.ok(res.foam, 'ocean foam texture');
  });

  assertNoLogs(logs, 'desktop');
  await ctx.close();

  /* --------------------------- mobile / touch --------------------------- */
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'zh-CN'
  });
  const mpage = await mctx.newPage();
  const mlogs = collectLogs(mpage);
  await suite.test('mobile (390×844 touch): compact default quality, drawer panels, no overflow', async () => {
    await mpage.goto(url, { waitUntil: 'load' });
    await waitReady(mpage);
    const init = await mpage.evaluate(() => ({
      quality: window.__sim.sim.quality,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      langBtn: !!document.getElementById('btnLang'),
      soundBtn: !!document.getElementById('btnSound'),
      narrowBar: getComputedStyle(document.getElementById('narrowBar')).display
    }));
    assert.equal(init.quality, 'medium');
    assert.ok(init.overflow <= 2, `horizontal overflow ${init.overflow}`);
    assert.ok(init.langBtn && init.soundBtn);
    assert.equal(init.narrowBar, 'flex');
    await mpage.tap('#openLeft');
    await mpage.waitForTimeout(400);
    assert.ok(await mpage.evaluate(() => document.getElementById('panelLeft').classList.contains('open')));
    await mpage.tap('#panelLeft .panel-close');
    await mpage.waitForTimeout(350);
    assert.ok(!(await mpage.evaluate(() => document.getElementById('panelLeft').classList.contains('open'))));
    await mpage.tap('#openRight');
    await mpage.waitForTimeout(400);
    assert.ok(await mpage.evaluate(() => document.getElementById('panelRight').classList.contains('open')));
    await mpage.tap('#panelRight .panel-close');
    await mpage.waitForTimeout(350);
    // touch target sizes (coarse pointer rules)
    const sizes = await mpage.evaluate(() => {
      const bar = document.querySelector('#narrowBar button');
      const seg = document.querySelector('#engineModeSeg button');
      return { barH: bar.getBoundingClientRect().height, segH: seg.getBoundingClientRect().height };
    });
    assert.ok(sizes.barH >= 44, `narrow bar button height ${sizes.barH}`);
    assert.ok(sizes.segH >= 28, `seg button height ${sizes.segH}`);
  });
  assertNoLogs(mlogs, 'mobile');
  await mctx.close();
} finally {
  await browser.close();
  if (ownServer) ownServer.stop();
}

suite.finish();
