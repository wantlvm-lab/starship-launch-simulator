/**
 * Standalone single-file smoke test (file://) + build consistency:
 *  - loads without a server, zero console errors/warnings
 *  - all inlined assets (GLB vehicles + coast props, Earth, ocean foam, beach) present
 *  - zh + en language modes, in-app language switch, transport + sound
 *  - repo single-file, dist/index.html and workspace-root copy are byte-identical
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  ROOT, launchBrowser, collectLogs, waitReady, assertNoLogs, makeSuite, fileUrl
} from './lib.mjs';

const suite = makeSuite('standalone');
const browser = await launchBrowser();
const sha1 = (fp) => crypto.createHash('sha1').update(fs.readFileSync(fp)).digest('hex');

try {
  await suite.test('built single file matches dist/index.html and workspace root copy', async () => {
    const a = path.join(ROOT, 'starship-launch-simulator.html');
    const b = path.join(ROOT, 'dist', 'index.html');
    const c = path.resolve(ROOT, '..', 'starship-launch-simulator.html');
    const files = [a, b, c].filter(fs.existsSync);
    assert.equal(files.length, 3, 'all three build copies should exist');
    const hashes = files.map(sha1);
    assert.ok(hashes.every(h => h === hashes[0]), `hash mismatch: ${hashes.join(', ')}`);
    const size = fs.statSync(a).size;
    console.log(`    build sha1 ${hashes[0]} size ${size} bytes`);
  });

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const logs = collectLogs(page);

  await suite.test('file:// loads, all assets inlined and functional, zero console noise', async () => {
    const t0 = Date.now();
    await page.goto(fileUrl(), { waitUntil: 'load' });
    await waitReady(page, 90000);
    const loadMs = Date.now() - t0;
    const info = await page.evaluate(() => {
      const { sim, simulator } = window.__sim;
      const s = simulator;
      const assets = s.assets;
      const hasMesh = (m) => { let ok = false; m && m.traverse && m.traverse(o => { if (o.isMesh && o.geometry && o.geometry.attributes.position) ok = true; }); return ok; };
      const hasGeo = (g) => !!(g && g.attributes && g.attributes.position);
      const meshGeos = [hasMesh(assets.models.ship), hasMesh(assets.models.booster),
        hasGeo(assets.models.coastLine), hasGeo(assets.models.coastCliff), hasGeo(assets.models.coastRocks)];
      const tex = (t) => !!(t && t.image && (t.image.width || t.image.naturalWidth));
      const res = performance.getEntriesByType('resource').map(r => r.name).filter(n => !n.startsWith('data:') && n !== location.href);
      return {
        meshGeos,
        earth: [assets.earth.day, assets.earth.clouds, assets.earth.night, assets.earth.spec].map(tex),
        ocean: [assets.ocean.normal, assets.ocean.detail, assets.ocean.foam].map(tex),
        coast: [assets.coast.diffuse, assets.coast.normal, assets.coast.rough,
          assets.coast.props.line.diffuse, assets.coast.props.cliff.diffuse, assets.coast.props.rocks.diffuse].map(tex),
        parts: Object.keys(s.rocket.shipParts).length + Object.keys(s.rocket.boosterParts).length,
        externalResources: res.length,
        lang: document.documentElement.lang
      };
    });
    assert.ok(loadMs < 45000, `load took ${loadMs} ms`);
    assert.ok(info.meshGeos.every(Boolean), `missing GLB geometries: ${info.meshGeos}`);
    assert.ok(info.earth.every(Boolean), `earth textures: ${info.earth}`);
    assert.ok(info.ocean.every(Boolean), `ocean textures: ${info.ocean}`);
    assert.ok(info.coast.every(Boolean), `coast textures: ${info.coast}`);
    assert.equal(info.parts, 10, `articulated node count ${info.parts}`);
    assert.equal(info.externalResources, 0, `external resource requests: ${info.externalResources}`);
    assert.equal(info.lang, 'zh-CN');
    console.log(`    loaded in ${loadMs} ms`);
  });

  await suite.test('standalone interactions: transport, seek, sound, screenshot', async () => {
    const res = await page.evaluate(async () => {
      const { sim, simulator } = window.__sim;
      sim.playing = false; sim.setCinematic(true); sim.seek(110);
      await new Promise(r => setTimeout(r, 350));
      const cap = document.getElementById('capTitle').textContent;
      document.getElementById('btnPlay').click();
      await new Promise(r => setTimeout(r, 350));
      const playing = sim.playing;
      document.getElementById('btnPlay').click();
      document.getElementById('btnSound').click();
      await new Promise(r => setTimeout(r, 250));
      const soundOn = document.getElementById('btnSound').classList.contains('on');
      document.getElementById('btnSound').click();
      const png = simulator.captureDataURL();
      return { cap, playing, soundOn, pngLen: png.length, pngHead: png.slice(0, 22), t: +sim.t.toFixed(2) };
    });
    assert.equal(res.cap, '助推器返航点火');
    assert.equal(res.playing, true);
    assert.equal(res.soundOn, true);
    assert.ok(res.pngHead.startsWith('data:image/png;base64,') && res.pngLen > 50000);
  });
  assertNoLogs(logs, 'standalone zh');
  await ctx.close();

  const ectx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const epage = await ectx.newPage();
  const elogs = collectLogs(epage);

  await suite.test('standalone file:// English mode (no CJK) and in-app language switch', async () => {
    await epage.goto(fileUrl(), { waitUntil: 'load' });
    await waitReady(epage, 90000);
    const info = await epage.evaluate(() => {
      let out = '';
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          const p = n.parentElement;
          if (!p || p.closest('script,style,#btnLang')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      while (w.nextNode()) out += w.currentNode.nodeValue;
      return {
        lang: document.documentElement.lang,
        title: document.title,
        cjk: (out.match(/[一-鿿]+/g) || []).length,
        langBtn: document.getElementById('btnLang').textContent
      };
    });
    assert.equal(info.lang, 'en');
    assert.equal(info.title, 'Starship Launch Simulator');
    assert.equal(info.cjk, 0, `CJK leaked: ${info.cjk}`);
    assert.equal(info.langBtn, '中文');

    await Promise.all([
      epage.waitForNavigation({ waitUntil: 'load' }),
      epage.click('#btnLang')
    ]);
    await waitReady(epage, 90000);
    const switched = await epage.evaluate(() => ({
      lang: document.documentElement.lang,
      search: location.search,
      title: document.title
    }));
    assert.equal(switched.lang, 'zh-CN');
    assert.ok(switched.search.includes('lang=zh'));
    assert.ok(switched.title.includes('星舰'));
  });
  assertNoLogs(elogs, 'standalone en');
  await ectx.close();
} finally {
  await browser.close();
}

suite.finish();
