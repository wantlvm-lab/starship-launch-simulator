/**
 * Language tests: en-US / zh-CN browser locales, ?lang= override, in-app
 * language switch with persistence, no CJK leaking into the English UI.
 */
import assert from 'node:assert/strict';
import {
  startServer, launchBrowser, collectLogs, waitReady, assertNoLogs, makeSuite
} from './lib.mjs';

const suite = makeSuite('i18n');
const ownServer = process.env.STARSHIP_URL ? null : await startServer();
const url = process.env.STARSHIP_URL || ownServer.url;
const browser = await launchBrowser();

async function countCjk(page) {
  return page.evaluate(() => {
    let out = '';
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || p.closest('script,style,#btnLang')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (w.nextNode()) out += w.currentNode.nodeValue;
    return (out.match(/[\u4e00-\u9fff]+/g) || []).length;
  });
}

async function open(locale, target = url) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale });
  const page = await ctx.newPage();
  const logs = collectLogs(page);
  await page.goto(target, { waitUntil: 'load' });
  await waitReady(page);
  return { ctx, page, logs };
}

try {
  await suite.test('en-US: fully English UI, zero CJK, language switch persists', async () => {
    const { ctx, page, logs } = await open('en-US');
    const info = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      title: document.title,
      speeds: [...document.querySelectorAll('#speedSeg button')].map(b => b.textContent),
      langBtn: document.getElementById('btnLang').textContent,
      soundBtn: document.getElementById('btnSound').textContent.trim(),
      camBtn: document.querySelector('.cam-btn span').textContent,
      jump: document.querySelector('.jump-chip')?.textContent,
      phase: document.getElementById('phaseZh').textContent,
      capEnDisp: getComputedStyle(document.getElementById('capEn')).display
    }));
    assert.equal(info.lang, 'en');
    assert.equal(info.title, 'Starship Launch Simulator');
    assert.equal(await countCjk(page), 0, `CJK text leaked into English UI: ${info.cjk}`);
    assert.deepEqual(info.speeds, ['0.25×', '0.5×', '1×', '2×', '5×', '7×', '10×']);
    assert.equal(info.langBtn, '中文');
    assert.ok(info.soundBtn === 'SND' || info.soundBtn === 'SND ON');
    assert.equal(info.camBtn, 'PAD WIDE');
    assert.ok(info.jump && /IGNITE/.test(info.jump));
    assert.equal(info.phase, 'PRE-LAUNCH');
    assert.equal(info.capEnDisp, 'none');

    // seek to boostback to check a dynamic caption
    await page.evaluate(() => {
      const { sim } = window.__sim; sim.playing = false; sim.setCinematic(true); sim.seek(110);
    });
    await page.waitForTimeout(500);
    const cap = await page.evaluate(() => ({ title: document.getElementById('capTitle').textContent }));
    assert.equal(cap.title, 'BOOSTBACK BURN');
    assert.equal(await countCjk(page), 0, 'dynamic English UI contains CJK');

    // click language button -> reload in zh
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'load' }),
      page.click('#btnLang')
    ]);
    await waitReady(page);
    const zh = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      url: location.search,
      title: document.title,
      langBtn: document.getElementById('btnLang').textContent,
      phase: document.getElementById('phaseZh').textContent
    }));
    assert.equal(zh.lang, 'zh-CN');
    assert.ok(zh.url.includes('lang=zh'));
    assert.ok(zh.title.includes('星舰'));
    assert.equal(zh.langBtn, 'EN');
    assert.equal(zh.phase, '发射前准备');

    // persistence: closing the query string still resolves to saved zh
    await page.goto(url, { waitUntil: 'load' });
    await waitReady(page);
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'zh-CN');

    assertNoLogs(logs, 'en-US');
    await ctx.close();
  });

  await suite.test('zh-CN: Chinese UI kept, dynamic captions localized', async () => {
    const { ctx, page, logs } = await open('zh-CN');
    const info = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      title: document.title,
      cjk: (document.body.innerText.match(/[一-鿿]+/g) || []).length,
      langBtn: document.getElementById('btnLang').textContent,
      camBtn: document.querySelector('.cam-btn span').textContent
    }));
    assert.equal(info.lang, 'zh-CN');
    assert.ok(info.title.includes('星舰'));
    assert.ok(info.cjk > 20);
    assert.equal(info.langBtn, 'EN');
    assert.equal(info.camBtn, '发射塔全景');
    await page.evaluate(() => {
      const { sim } = window.__sim; sim.playing = false; sim.setCinematic(true); sim.seek(110);
    });
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.getElementById('capTitle').textContent), '助推器返航点火');
    assertNoLogs(logs, 'zh-CN');
    await ctx.close();
  });

  await suite.test('?lang= query override beats browser locale', async () => {
    for (const [locale, q, expectLang] of [['en-US', 'zh', 'zh-CN'], ['zh-CN', 'en', 'en']]) {
      const { ctx, page, logs } = await open(locale, url + '?lang=' + q);
      const lang = await page.evaluate(() => document.documentElement.lang);
      assert.equal(lang, expectLang, `${locale} ?lang=${q}`);
      if (q === 'en') {
        assert.equal(await countCjk(page), 0);
      }
      assertNoLogs(logs, `${locale}?lang=${q}`);
      await ctx.close();
    }
  });

  await suite.test('sound toggle creates WebAudio graph without errors', async () => {
    const { ctx, page, logs } = await open('zh-CN');
    await page.click('#btnSound');
    await page.waitForTimeout(350);
    const on = await page.evaluate(() => ({
      cls: document.getElementById('btnSound').classList.contains('on'),
      txt: document.getElementById('btnSound').textContent,
      state: window.__sim ? 'ready' : 'no'
    }));
    assert.ok(on.cls, 'sound button should be active');
    assert.ok(on.txt.includes('开'), `sound button label: ${on.txt}`);
    await page.click('#btnSound');
    await page.waitForTimeout(200);
    assert.ok(!(await page.evaluate(() => document.getElementById('btnSound').classList.contains('on'))));
    assertNoLogs(logs, 'sound');
    await ctx.close();
  });
} finally {
  await browser.close();
  if (ownServer) ownServer.stop();
}

suite.finish();
