/* ============================================================================
 *  Runtime language.
 *  Priority: ?lang=zh|en query override → saved choice (localStorage) →
 *  browser language. Chinese browsers get Chinese; English and every other
 *  non-Chinese language get the fully English UI. The in-app language button
 *  writes the saved choice and reloads with the matching ?lang= parameter.
 * ========================================================================== */

export const LANG_STORAGE_KEY = 'starship.lang';

function readSavedLang() {
  try {
    const v = localStorage.getItem(LANG_STORAGE_KEY);
    if (v === 'en' || v === 'zh') return v;
  } catch (e) { /* storage may be unavailable on file:// */ }
  return null;
}

function detectLang() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'en' || q === 'zh') return q;
  } catch (e) { /* ignore */ }
  const saved = readSavedLang();
  if (saved) return saved;
  const prefs = (navigator.languages && navigator.languages.length)
    ? navigator.languages : [navigator.language || 'zh'];
  for (const p of prefs) {
    const s = String(p || '').toLowerCase();
    if (s.startsWith('zh')) return 'zh';
    if (s.startsWith('en')) return 'en';
  }
  return 'en';   // anything else than Chinese defaults to English
}

export const LANG = detectLang();
export const IS_EN = LANG === 'en';

/** Pick the Chinese or English string for the active language. */
export const loc = (zh, en) => (IS_EN ? en : zh);

/** Persist the chosen language and reload the page in that language. */
export function switchLang(next) {
  const lang = next === 'zh' ? 'zh' : 'en';
  try { localStorage.setItem(LANG_STORAGE_KEY, lang); } catch (e) { /* ignore */ }
  try {
    const url = new URL(location.href);
    url.searchParams.set('lang', lang);
    location.href = url.href;
  } catch (e) {
    location.reload();
  }
}

/* --------------------------------------------------------------------------
 *  Static markup dictionary (index.html). Keys are trimmed text-node values.
 * ------------------------------------------------------------------------ */
const TEXT_MAP = {
  'Starship Launch Simulator · 星舰发射模拟器': 'Starship Launch Simulator',
  '任务控制': 'Mission Control',
  '播放控制': 'Transport',
  '发射时间轴': 'Mission Timeline',
  '播放速度': 'Playback Speed',
  '模拟任务参数': 'Mission Parameters',
  '级间分离时刻': 'Stage separation',
  '演示任务节点，可随任务参数调整；非真实飞行时序。': 'Demo mission nodes adjustable with parameters; not real flight timing.',
  '摄像机系统': 'Camera System',
  '电影运镜': 'Cinematic',
  '追踪目标': 'Track target',
  '星舰': 'Starship',
  '助推器': 'Booster',
  '保存当前画面': 'Save Frame',
  '遥测与系统': 'Telemetry & Systems',
  '实时遥测': 'Live Telemetry',
  '发射前准备': 'Pre-launch',
  '高度': 'Altitude',
  '速度': 'Velocity',
  '航程': 'Downrange',
  '推力': 'Thrust',
  '助推器引擎': 'Booster Engines',
  '星舰引擎': 'Ship Engines',
  '猛禽发动机': '',
  '自动时序': 'Auto',
  '手动点火': 'Manual',
  '助推器 33': 'Booster 33',
  '星舰 6': 'Ship 6',
  '选中引擎': 'Selected engine',
  '中心 3': 'Center 3',
  '内环 10': 'Inner 10',
  '外环 20': 'Outer 20',
  '全部点火': 'All Ignite',
  '全部关闭': 'All Off',
  '点击任意发动机可单独控制；自动时序按环分组依次启动。': 'Click any engine to toggle it; the auto timeline ignites ring by ring.',
  '火焰与烟雾': 'Flame & Smoke',
  '火焰强度': 'Flame intensity',
  '烟雾浓度': 'Smoke density',
  '筷子机械臂': 'Chopstick Arms',
  '手动控制': 'Manual',
  '左臂开合': 'Left arm',
  '右臂开合': 'Right arm',
  '滑车高度': 'Carriage height',
  '发射场全景推近': 'Pad Establishing',
  '拖动旋转 · 滚轮缩放 · 双击退出自由观察': 'Drag to orbit · Scroll to zoom · Double-click to exit free view',
  '播放 / 暂停': 'Play / Pause',
  '视角': 'Views',
  '步进': 'Step',
  '截图': 'Screenshot',
  '遥测系统': 'Telemetry',
  '星舰 · 超重型火箭 实时 3D 发射模拟': 'Starship · Super Heavy — real-time 3D launch simulation'
};

const ATTR_MAP = {
  '渲染画质': 'Render quality',
  '切换语言': 'Switch language',
  '音效开关': 'Sound toggle',
  '任务控制': 'Mission Control',
  '收起面板': 'Collapse panel',
  '播放 / 暂停（空格）': 'Play / Pause (Space)',
  '倒放': 'Reverse',
  '重置模拟（R）': 'Reset simulation (R)',
  '发射时间轴': 'Mission timeline',
  '播放速度': 'Playback speed',
  '电影运镜（C）': 'Cinematic camera (C)',
  '保存当前 3D 画面（S）': 'Save current 3D frame (S)',
  '遥测与系统': 'Telemetry & Systems',
  '发动机控制模式': 'Engine control mode',
  '发动机分组': 'Engine group',
  '机械臂控制模式': 'Arm control mode'
};

/**
 * Localize the static HTML (called once at boot, before the UI builds).
 */
export function applyStaticI18n() {
  document.documentElement.lang = IS_EN ? 'en' : 'zh-CN';
  if (!IS_EN) return;
  document.title = 'Starship Launch Simulator';

  document.querySelectorAll('[aria-label], [title], [alt], [placeholder]').forEach(el => {
    for (const a of ['aria-label', 'title', 'alt', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v && ATTR_MAP[v]) el.setAttribute(a, ATTR_MAP[v]);
    }
  });

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || p.closest('script,style')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const raw = n.nodeValue;
    const key = raw.trim();
    if (!key || !(key in TEXT_MAP)) continue;
    const lead = raw.match(/^\s*/)[0];
    const trail = raw.match(/\s*$/)[0];
    n.nodeValue = lead + TEXT_MAP[key] + trail;
  }

  // hide secondary translations that now duplicate the primary label
  // (e.g. big title "Mission Control" + small caps "MISSION CONTROL")
  document.querySelectorAll('.panel-titles span, .sec-title em, label em, .tgl-label + em, .btn-shot em, span.veh em').forEach(el => {
    const parent = el.parentElement;
    if (!parent) return;
    const sib = Array.from(parent.childNodes)
      .filter(n => n !== el)
      .map(n => n.textContent || '')
      .join('').trim();
    const own = (el.textContent || '').trim();
    if (own && sib && sib.toLowerCase() === own.toLowerCase()) el.style.display = 'none';
  });

  // the phase / caption secondary lines are driven by the UI; in English the
  // primary line itself is English, so hide the secondary line
  for (const sel of ['.phase-en', '.cap-en']) {
    const el = document.querySelector(sel);
    if (el) el.style.display = 'none';
  }
}
