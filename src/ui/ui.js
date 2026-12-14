import {
  QUALITIES, SPEEDS, CAMERA_VIEWS, QUICK_JUMPS, getPhase, getEvents,
  BOOSTER_ENGINES, SHIP_ENGINES, MISSION
} from '../config.js';
import { engineStatus } from '../sim/engines.js';
import { getCineShots, getShotInfo } from '../three/CameraDirector.js';
import { IS_EN, loc, switchLang } from '../i18n.js';
import { SimAudio } from '../audio.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const ICONS = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.6v14.8l12-7.4z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1" fill="currentColor"/></svg>',
  reverse: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 4.5 12 11 19M20 5l-6.5 7 6.5 7"/></svg>',
  reset: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.5-5.8M4.2 4.4v4.8h4.8"/></svg>',
  tower: '<svg viewBox="0 0 24 24"><path d="M12 2.5v19M6.5 21.5 12 2.5l5.5 19M8 9.5h8M7 14h10M5 21.5h14"/></svg>',
  engine: '<svg viewBox="0 0 24 24"><path d="M8.3 3.5h7.4v4.2l3.2 12.8H5.1L8.3 7.7z"/><path d="M9.6 3.5V2h4.8v1.5M9.3 12.5h5.4M11 17.5h2"/></svg>',
  arm: '<svg viewBox="0 0 24 24"><path d="M4 2.5v19M4 8.5l14.5 3.1M4 15.5l14.5-3.1M18 9h2.5v6H18"/><path d="M16.5 12h5"/></svg>',
  ground: '<svg viewBox="0 0 24 24"><path d="M3 21h18M8 21l2.8-6.2M16 21l-2.8-6.2M12 14.8V9"/><circle cx="12" cy="6.2" r="2.9"/><path d="M10 14.8h4"/></svg>',
  rocket: '<svg viewBox="0 0 24 24"><path d="M12 2c3.1 3 4.6 6.8 4.6 11v3.2l2.4 2.9-3-.7-1 2.6H9l-1-2.6-3 .7 2.4-2.9V13c0-4.2 1.5-8 4.6-11Z"/><circle cx="12" cy="10" r="1.5"/><path d="M9.5 21.2 12 19l2.5 2.2"/></svg>',
  orbit: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="9.2" ry="4.1" transform="rotate(-28 12 12)"/><circle cx="12" cy="12" r="2.3"/><circle cx="19.3" cy="5.8" r="1.3"/></svg>'
};

const VIEW_TO_SHOT = { establish: 'wide', tower: 'arms', engines: 'engines', liftoff: 'ground', ascent: 'chase', high: 'chase', staging: 'chase', boostback: 'chase', ship: 'chase', catch: 'wide' };
const STATE_LABEL = {
  off: loc('OFF / 关机', 'OFF'),
  prestart: loc('PRESTART / 预启动', 'PRESTART'),
  igniting: loc('IGNITING / 点火中', 'IGNITING'),
  on: loc('RUNNING / 工作中', 'RUNNING')
};

function fmtClock(t) {
  const sign = t < -0.0001 ? '−' : '+';
  const a = Math.abs(t);
  const m = Math.floor(a / 60);
  const s = (a - m * 60).toFixed(1).padStart(4, '0');
  return `T${sign} ${String(m).padStart(2, '0')}:${s}`;
}
function fmtSigned(t) {
  const v = Math.round(t);
  return v < 0 ? `T− ${Math.abs(v)}s` : `T+${v}s`;
}
function fmtShortClock(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function setText(el, v) {
  if (!el) return;
  if (el.__v !== v) { el.__v = v; el.textContent = v; }
}
function setClass(el, cls, on) {
  if (!el) return;
  if (el.classList.contains(cls) !== !!on) el.classList.toggle(cls, !!on);
}
function setRangeFill(el) {
  const min = parseFloat(el.min), max = parseFloat(el.max), v = parseFloat(el.value);
  const pct = Math.max(0, Math.min(100, (v - min) / (max - min) * 100));
  el.style.setProperty('--pct', pct.toFixed(1) + '%');
}

export function createUI(sim, simulator) {
  const el = {};
  const ui = {
    engineGroup: 'booster',
    selected: { group: 'booster', idx: 0 },
    hover: null,
    scrubbing: false,
    resumeAfterScrub: false,
    builtEngineKey: '',
    builtTlKey: '',
    capKey: '',
    capTimer: null,
    toastTimer: null,
    lastSepLabel: null
  };

  /* ------------------------------ refs ------------------------------ */
  ['clock', 'btnPlay', 'btnReverse', 'btnReset', 'runDot', 'runStatus', 'runDir', 'tlTime', 'tlRangeLabel', 'tlFill', 'tlEvents', 'tlRange', 'jumpRow',
    'speedSeg', 'sepRange', 'sepVal', 'camGrid', 'btnCine', 'targetSeg', 'btnShot', 'phaseStrip', 'phaseCode', 'phaseZh', 'phaseEn',
    'teleAlt', 'teleVel', 'teleDr', 'teleThr', 'teleEngB', 'teleEngS', 'thrFill', 'vehShip', 'vehBooster', 'vehShipData', 'vehBoosterData',
    'engCount', 'engineModeSeg', 'engineGroupSeg', 'engineMap', 'engDots', 'engInfoName', 'engInfoState', 'ringLegend', 'engAllOn', 'engAllOff',
    'engineHint', 'flameRange', 'flameVal', 'smokeRange', 'smokeVal', 'armModeSeg', 'armState', 'armSliders', 'armLRange', 'armRRange', 'armCRange',
    'armLVal', 'armRVal', 'armCVal', 'shotCaption', 'capKicker', 'capTitle', 'capEn', 'freeHint', 'keyHint', 'toast', 'flash', 'qualitySeg',
    'panelRight', 'panelLeft', 'narrowBar', 'openLeft', 'openRight', 'clockBlock', 'btnLang', 'btnSound'].forEach(id => el[id] = document.getElementById(id));
  if (el.btnLang) {
    el.btnLang.textContent = IS_EN ? '中文' : 'EN';
    el.btnLang.title = loc('切换语言 · English', 'Switch language · 中文');
    el.btnLang.setAttribute('aria-label', loc('切换语言', 'Switch language'));
    el.btnLang.addEventListener('click', () => switchLang(IS_EN ? 'zh' : 'en'));
  }
  const audio = new SimAudio();
  function syncSoundBtn() {
    if (!el.btnSound) return;
    el.btnSound.classList.toggle('on', audio.enabled);
    el.btnSound.textContent = audio.enabled ? (IS_EN ? 'SND ON' : '音效 开') : (IS_EN ? 'SND' : '音效');
    el.btnSound.title = audio.enabled ? loc('关闭音效', 'Mute sound') : loc('开启音效', 'Enable sound');
    el.btnSound.setAttribute('aria-label', loc('音效开关', 'Sound toggle'));
  }
  syncSoundBtn();
  if (el.btnSound) el.btnSound.addEventListener('click', async () => {
    await audio.setEnabled(!audio.enabled);
    syncSoundBtn();
    toast(audio.enabled ? loc('音效已开启 · 模拟发动机与喷水噪声', 'Sound on · simulated engines and deluge') : loc('音效已关闭', 'Sound off'));
  });
  // the engine-wrap class is optional in HTML
  const engineMapEl = $('#engineMap');

  /* ------------------------------ toast ----------------------------- */
  function toast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1900);
  }

  /* ------------------------------ quality --------------------------- */
  {
    const wrap = el.qualitySeg;
    if (wrap) {
      wrap.innerHTML = '<span>QUALITY</span>' + QUALITIES.map(q => `<button type="button" data-q="${q.id}" title="${loc(q.zh + '画质', q.en + ' quality')}">${q.label}</button>`).join('');
      wrap.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-q]');
        if (!b) return;
        simulator.setQuality(b.dataset.q);
        const q = QUALITIES.find(q => q.id === b.dataset.q);
        toast(loc(`渲染画质 · ${q.zh} (${b.textContent})`, `Render quality · ${q.en} (${b.textContent})`));
      });
    }
  }

  /* ------------------------------ speeds ---------------------------- */
  {
    el.speedSeg.innerHTML = SPEEDS.map(s => `<button type="button" data-speed="${s}">${s}×</button>`).join('');
    el.speedSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-speed]');
      if (!b) return;
      sim.setSpeed(parseFloat(b.dataset.speed));
    });
  }

  /* ------------------------------ camera grid ----------------------- */
  {
    el.camGrid.innerHTML = CAMERA_VIEWS.map((c, i) => {
      const name = loc(c.zh, c.en);
      const tip = loc(`${c.zh} · ${c.en}（快捷键 ${i + 1}）`, `${c.en} (key ${i + 1})`);
      return `
      <button type="button" class="cam-btn" data-view="${c.id}" title="${tip}">
        ${ICONS[c.icon] || ICONS.orbit}<span>${name}</span><span class="cam-num">${i + 1}</span>
      </button>`;
    }).join('');
    el.camGrid.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-view]');
      if (!b) return;
      sim.setCameraMode(b.dataset.view);
      const v = CAMERA_VIEWS.find(c => c.id === b.dataset.view);
      toast(loc(`摄像机 · ${v.zh}`, `Camera · ${v.en}`));
    });
  }

  /* ------------------------------ timeline events / jumps ----------- */
  function rebuildTimeline() {
    const key = `${sim.tSep}|${sim.tSeco}`;
    if (key === ui.builtTlKey) return;
    ui.builtTlKey = key;
    const events = getEvents(sim.tSep, sim.tSeco);
    const span = MISSION.tMax - MISSION.tMin;
    el.tlEvents.innerHTML = events.map(ev => {
      const left = ((ev.t - MISSION.tMin) / span * 100).toFixed(2);
      const evName = loc(ev.zh, ev.en);
      const evTip = loc(`${fmtSigned(ev.t)} · ${ev.zh} ${ev.en}`, `${fmtSigned(ev.t)} · ${ev.en}`);
      return `<button type="button" class="tl-ev ${ev.kind}" style="left:${left}%" data-t="${ev.t}" title="${evTip}"><span>${evName}</span></button>`;
    }).join('');
    el.jumpRow.innerHTML = QUICK_JUMPS.map(q => {
      const t = q.t(sim.tSep, sim.tSeco);
      const major = (q.id === 'liftoff' || q.id === 'staging') ? ' major' : '';
      const tip = loc(`跳转至 ${fmtSigned(t)}`, `Jump to ${fmtSigned(t)}`);
      return `<button type="button" class="jump-chip${major}" data-jump="${t}" title="${tip}">${loc(q.zh, q.en)}</button>`;
    }).join('');
    el.tlRangeLabel.textContent = `${fmtSigned(MISSION.tMin).replace(' ', ' ')} → ${fmtSigned(MISSION.tMax).replace(' ', ' ')}`;
  }
  el.tlEvents.addEventListener('click', (e) => {
    const b = e.target.closest('.tl-ev');
    if (!b) return;
    sim.seek(parseFloat(b.dataset.t));
  });
  el.jumpRow.addEventListener('click', (e) => {
    const b = e.target.closest('[data-jump]');
    if (!b) return;
    sim.seek(parseFloat(b.dataset.jump));
  });
  el.tlRange.addEventListener('input', () => {
    sim.seek(parseFloat(el.tlRange.value));
  });
  el.tlRange.addEventListener('pointerdown', () => {
    ui.scrubbing = true;
    ui.resumeAfterScrub = sim.playing;
    if (sim.playing) sim.pause();
  });
  window.addEventListener('pointerup', () => {
    if (!ui.scrubbing) return;
    ui.scrubbing = false;
    if (ui.resumeAfterScrub) sim.play();
  });
  window.addEventListener('pointercancel', () => { ui.scrubbing = false; });

  /* ------------------------------ transport ------------------------- */
  el.btnPlay.addEventListener('click', () => sim.togglePlay());
  el.btnReverse.addEventListener('click', () => {
    sim.toggleReverse();
    toast(sim.direction < 0 ? loc('倒放模式 · REVERSE', 'Reverse mode · REVERSE') : loc('正向播放 · FORWARD', 'Forward playback · FORWARD'));
  });
  el.btnReset.addEventListener('click', () => {
    sim.reset({ keepQuality: true, autoplay: false });
    ui.builtTlKey = '';
    toast(loc('模拟已重置 · 所有状态恢复初始值', 'Simulation reset · initial state restored'));
  });
  el.btnCine.addEventListener('click', () => {
    sim.setCinematic(!sim.cinematic);
  });
  function pickTarget(name) {
    sim.setTarget(name);
    // during the cinematic post-separation tracking, choosing a vehicle hands over to the chase camera
    if (sim.cinematic && sim.t >= sim.tSep - 2) {
      sim.setCameraMode('chase');
      toast(loc(`追踪目标 · ${name === 'booster' ? '助推器' : '星舰'} · 火箭跟随视角`, `Track target · ${name === 'booster' ? 'Booster' : 'Starship'} · vehicle chase camera`));
    }
  }
  el.targetSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-target]');
    if (!b) return;
    pickTarget(b.dataset.target);
  });
  const vehClick = (e) => {
    pickTarget(e.currentTarget.dataset.veh);
  };
  el.vehShip.addEventListener('click', vehClick);
  el.vehBooster.addEventListener('click', vehClick);

  /* ------------------------------ params ---------------------------- */
  el.sepRange.addEventListener('input', () => {
    sim.setSeparationTime(parseFloat(el.sepRange.value));
    setRangeFill(el.sepRange);
  });
  el.flameRange.addEventListener('input', () => {
    sim.setFlameGain(parseFloat(el.flameRange.value) / 100);
    setRangeFill(el.flameRange);
    setText(el.flameVal, el.flameRange.value + '%');
  });
  el.smokeRange.addEventListener('input', () => {
    sim.setSmokeDensity(parseFloat(el.smokeRange.value) / 100);
    setRangeFill(el.smokeRange);
    setText(el.smokeVal, el.smokeRange.value + '%');
  });
  el.sepRange.style.setProperty('--acc', 'var(--amber)');

  /* ------------------------------ engines --------------------------- */
  function buildEngineDots() {
    const mk = (group, defs, range) => defs.map((d, i) => {
      const left = 50 + (d.x / range) * 43;
      const top = 50 - (d.z / range) * 43;
      const extra = defs === SHIP_ENGINES && d.kind === 'RVac' ? ' ship-kind-rvac' : '';
      const ring = d.ring === 'center' ? ' center' : '';
      const tip = `${d.name} · ${loc(d.ringZh || d.kindZh, d.ringEn || d.kindEn)} · ${d.ring || d.kind}`;
      return `<button type="button" class="eng-dot${ring}${extra}" data-group="${group}" data-i="${i}" style="left:${left.toFixed(2)}%;top:${top.toFixed(2)}%" title="${tip}" aria-label="${tip}"></button>`;
    }).join('');
    el.engDots.innerHTML = mk('booster', BOOSTER_ENGINES, 4.5) + mk('ship', SHIP_ENGINES, 3.15);
    $$('.eng-dot', el.engDots).forEach((b, _, all) => {
      const grp = b.dataset.group;
      const idx = parseInt(b.dataset.i, 10);
      b.style.display = grp === ui.engineGroup ? '' : 'none';
      b.addEventListener('mouseenter', () => { ui.hover = { group: grp, idx }; });
      b.addEventListener('mouseleave', () => { if (ui.hover && ui.hover.group === grp && ui.hover.idx === idx) ui.hover = null; });
      b.addEventListener('click', () => {
        ui.selected = { group: grp, idx };
        sim.toggleEngine(grp, idx);
      });
    });
    updateEngineTabStatic();
  }
  function updateEngineTabStatic() {
    const ship = ui.engineGroup === 'ship';
    el.ringLegend.innerHTML = ship
      ? `<span><i class="dot c"></i>${loc('海平面型 3', 'Sea-level 3')}</span><span><i class="dot m"></i>${loc('真空型 RVac 3', 'Vacuum RVac 3')}</span>`
      : `<span><i class="dot c"></i>${loc('中心环 3', 'Center 3')}</span><span><i class="dot m"></i>${loc('内环 10', 'Inner 10')}</span><span><i class="dot o"></i>${loc('外环 20', 'Outer 20')}</span>`;
    $$('.eng-dot', el.engDots).forEach(b => { b.style.display = b.dataset.group === ui.engineGroup ? '' : 'none'; });
    // keep selection inside the visible group
    if (ui.selected.group !== ui.engineGroup) ui.selected = { group: ui.engineGroup, idx: 0 };
    ui.hover = null;
    const chip = el.engCount.parentElement;
    if (chip) chip.querySelector('i').textContent = ship ? '/6' : '/33';
  }
  el.engineModeSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    sim.setEngineMode(b.dataset.mode);
  });
  el.engineGroupSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-group]');
    if (!b) return;
    ui.engineGroup = b.dataset.group;
    updateEngineTabStatic();
  });
  el.engAllOn.addEventListener('click', () => sim.setAllEngines(ui.engineGroup, true));
  el.engAllOff.addEventListener('click', () => sim.setAllEngines(ui.engineGroup, false));
  buildEngineDots();

  /* ------------------------------ arms ------------------------------ */
  const armMap = [['armLRange', 'left', 'armLVal'], ['armRRange', 'right', 'armRVal'], ['armCRange', 'carriage', 'armCVal']];
  armMap.forEach(([rid, part, vid]) => {
    const inp = el[rid];
    inp.style.setProperty('--acc', 'var(--amber)');
    inp.addEventListener('input', () => {
      sim.setArmManual(part, parseFloat(inp.value) / 100);
      setRangeFill(inp);
      setText(el[vid], inp.value + '%');
    });
  });
  el.armModeSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    sim.setArmMode(b.dataset.mode);
    if (b.dataset.mode === 'manual') toast(loc('机械臂手动控制 · 左/右臂与滑车独立可调', 'Arms manual control · left/right arm and carriage'));
    else toast(loc('机械臂自动时序 · 随发射流程联动', 'Arms auto timeline · synced with the launch sequence'));
  });

  /* ------------------------------ screenshot ------------------------ */
  function takeScreenshot() {
    try {
      const url = simulator.captureDataURL();
      const a = document.createElement('a');
      const tag = sim.t < 0 ? `Tm${Math.abs(sim.t).toFixed(0)}` : `Tp${sim.t.toFixed(0)}`;
      a.href = url; a.download = `starship_${tag}s.png`;
      document.body.appendChild(a); a.click(); a.remove();
      el.flash.classList.add('on');
      requestAnimationFrame(() => requestAnimationFrame(() => el.flash.classList.remove('on')));
      toast(loc(`已保存当前画面 · starship_${tag}s.png`, `Frame saved · starship_${tag}s.png`));
    } catch (err) {
      console.error(err);
      toast(loc('截图失败：浏览器不支持画布导出', 'Screenshot failed: canvas export not supported'));
    }
  }
  el.btnShot.addEventListener('click', takeScreenshot);

  // double-click the viewport to leave free orbit
  const canvasEl = document.getElementById('scene');
  if (canvasEl) canvasEl.addEventListener('dblclick', () => {
    if (!sim.cinematic && sim.cameraMode === 'free') {
      sim.setCameraMode('wide');
      toast(loc('已退出自由观察 · 发射塔全景', 'Free orbit exited · pad wide'));
    }
  });

  /* ------------------------------ panels (narrow) ------------------- */
  function closePanels() { el.panelLeft.classList.remove('open'); el.panelRight.classList.remove('open'); }
  el.openLeft.addEventListener('click', () => { el.panelRight.classList.remove('open'); el.panelLeft.classList.toggle('open'); });
  el.openRight.addEventListener('click', () => { el.panelLeft.classList.remove('open'); el.panelRight.classList.toggle('open'); });
  $$('.panel-close').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.close === 'left') el.panelLeft.classList.remove('open'); else el.panelRight.classList.remove('open');
  }));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePanels();
  });

  /* ------------------------------ keyboard -------------------------- */
  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.code === 'Space') {
      if (inField || tag === 'BUTTON') return;
      e.preventDefault(); sim.togglePlay();
    } else if (e.key === 'c' || e.key === 'C') {
      sim.setCinematic(!sim.cinematic);
    } else if (e.key === 'r' || e.key === 'R') {
      if (inField) return;
      sim.reset({ keepQuality: true, autoplay: false }); ui.builtTlKey = '';
      toast(loc('模拟已重置 · 所有状态恢复初始值', 'Simulation reset · initial state restored'));
    } else if (e.key === 's' || e.key === 'S') {
      if (inField) return;
      takeScreenshot();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (inField) return;
      e.preventDefault();
      sim.step(e.key === 'ArrowLeft' ? -1 : 1);
    } else if (e.key >= '1' && e.key <= '6') {
      if (inField) return;
      const v = CAMERA_VIEWS[parseInt(e.key, 10) - 1];
      if (v) { sim.setCameraMode(v.id); toast(loc(`摄像机 · ${v.zh}`, `Camera · ${v.en}`)); }
    } else if (e.key === 'f' || e.key === 'F') {
      sim.setCameraMode('free');
    }
  });

  /* ================================================================== */
  /*  Per-frame render                                                   */
  /* ================================================================== */
  function update(view) {
    if (!view) return;
    audio.update(view);
    const t = sim.t, tSep = sim.tSep, tSeco = sim.tSeco;
    const stacked = view.stacked;

    rebuildTimeline();

    /* ---- clock & phase ---- */
    const phase = getPhase(t, tSep, tSeco);
    setText(el.clock, fmtClock(t));
    setText(el.tlTime, fmtClock(t));
    setText(el.phaseCode, phase.code);
    setText(el.phaseZh, loc(phase.zh, phase.en));
    setText(el.phaseEn, IS_EN ? '' : phase.en);
    if (el.phaseStrip.dataset.tone !== phase.tone) {
      el.phaseStrip.dataset.tone = phase.tone;
      el.phaseStrip.classList.remove('amber', 'violet', 'cyan');
      el.phaseStrip.classList.add(phase.tone);
    }
    const clockBlock = el.clockBlock;
    if (clockBlock && clockBlock.dataset.tone !== phase.tone) {
      clockBlock.dataset.tone = phase.tone;
      clockBlock.classList.remove('hot', 'violet', 'cold');
      if (phase.tone === 'amber') clockBlock.classList.add('hot');
      else if (phase.tone === 'violet') clockBlock.classList.add('violet');
      else clockBlock.classList.add('cold');
    }

    /* ---- transport ---- */
    const p = sim.playing;
    if (ui.lastPlaying !== p) {
      ui.lastPlaying = p;
      setClass(el.btnPlay, 'paused', !p);
      el.btnPlay.innerHTML = p ? `${ICONS.pause}<span>PAUSE</span>` : `${ICONS.play}<span>START</span>`;
    }
    if (!ui.transportInited) {
      ui.transportInited = true;
      el.btnReverse.innerHTML = `${ICONS.reverse}<span>${loc('倒放', 'REV')}</span>`;
      el.btnReset.innerHTML = `${ICONS.reset}<span>RESET</span>`;
      setClass(el.btnPlay, 'paused', !p);
      el.btnPlay.innerHTML = p ? `${ICONS.pause}<span>PAUSE</span>` : `${ICONS.play}<span>START</span>`;
    }
    setClass(el.btnReverse, 'on', sim.direction < 0);
    el.runDot.className = 'run-dot' + (!p ? ' paused' : (sim.direction < 0 ? ' rev' : ''));
    const statusText = !p ? (t >= MISSION.tMax - 0.01 ? 'COMPLETE · END OF SIM' : 'PAUSED') : (sim.direction < 0 ? 'REVERSE' : 'PLAYING');
    setText(el.runStatus, `${statusText} · ${sim.speed}×`);
    setText(el.runDir, sim.direction < 0 ? 'REVERSE' : 'FORWARD');

    /* ---- timeline ---- */
    const span = MISSION.tMax - MISSION.tMin;
    const pct = Math.max(0, Math.min(100, (t - MISSION.tMin) / span * 100));
    el.tlFill.style.width = pct.toFixed(2) + '%';
    if (!ui.scrubbing) el.tlRange.value = t.toFixed(2);

    /* ---- speed / quality / params ---- */
    $$('button[data-speed]', el.speedSeg).forEach(b => setClass(b, 'on', parseFloat(b.dataset.speed) === sim.speed));
    if (el.qualitySeg) $$('button[data-q]', el.qualitySeg).forEach(b => setClass(b, 'on', b.dataset.q === sim.quality));
    setClass(el.btnCine, 'on', sim.cinematic);

    // separation slider / label
    if (document.activeElement !== el.sepRange) el.sepRange.value = tSep;
    setRangeFill(el.sepRange);
    setText(el.sepVal, fmtSigned(tSep));

    /* ---- camera buttons ---- */
    let liveShot = null;
    if (sim.cinematic) liveShot = getShotInfo(t, tSep);
    const activeView = sim.cinematic ? (VIEW_TO_SHOT[liveShot.id] || 'wide') : sim.cameraMode;
    $$('.cam-btn', el.camGrid).forEach(b => {
      setClass(b, 'on', b.dataset.view === activeView);
      setClass(b, 'cine-live', sim.cinematic && b.dataset.view === activeView);
    });
    $$('button[data-target]', el.targetSeg).forEach(b => setClass(b, 'on', b.dataset.target === sim.target));

    /* ---- caption ---- */
    let cap;
    if (sim.cinematic) {
      const shots = getCineShots(tSep);
      const isSeco = liveShot.id === 'ship' && t >= tSeco - 1.2;
      const isCatch = liveShot.id === 'catch';
      const caught = isCatch && t >= tSep + MISSION.boosterCatchDt - 0.6;
      const capZh = isCatch ? (caught ? '筷子捕获 · 回收成功' : '助推器返场 · 着陆点火')
        : isSeco ? '二级关机 · 滑行段' : liveShot.zh;
      const capEn = isCatch ? (caught ? 'CHOPSTICK CATCH' : 'BOOSTER RETURN · LANDING BURN')
        : isSeco ? 'SECO · ORBITAL COAST' : liveShot.en;
      cap = {
        kicker: `CINEMATIC SHOT ${String(liveShot.num).padStart(2, '0')} / ${String(shots.length).padStart(2, '0')}`,
        title: loc(capZh, capEn),
        en: IS_EN ? '' : capEn
      };
    } else {
      const v = CAMERA_VIEWS.find(c => c.id === sim.cameraMode) || CAMERA_VIEWS[0];
      const idx = CAMERA_VIEWS.indexOf(v) + 1;
      cap = { kicker: `MANUAL CAMERA · ${String(idx).padStart(2, '0')} / 06`, title: loc(v.zh, v.en), en: IS_EN ? '' : v.en };
    }
    const capKey = cap.kicker + '|' + cap.title;
    if (capKey !== ui.capKey) {
      const first = ui.capKey === '';
      ui.capKey = capKey;
      // update the text immediately (frame drops can delay timers) and run a
      // short fade-in animation so the caption still reads as a transition
      el.capKicker.textContent = cap.kicker;
      el.capTitle.textContent = cap.title;
      el.capEn.textContent = cap.en;
      if (!first && el.shotCaption.animate) {
        try {
          el.shotCaption.animate(
            [{ opacity: 0.15, transform: 'translateX(-50%) translateY(3px)' }, { opacity: 1, transform: 'translateX(-50%)' }],
            { duration: 300, easing: 'ease-out' }
          );
        } catch (e) { /* Web Animations optional */ }
      }
    }
    const isFree = !sim.cinematic && sim.cameraMode === 'free';
    setClass(el.freeHint, 'show', isFree);
    setClass(el.keyHint, 'hide', isFree);

    /* ---- telemetry ---- */
    const useBooster = !stacked && sim.target === 'booster';
    const alt = useBooster ? view.boostAlt : view.shipAlt;
    const vel = useBooster ? view.boostV : view.shipV;
    const dr = useBooster ? view.boostDr : view.shipDr;
    setText(el.teleAlt, alt < 10 ? alt.toFixed(2) : alt.toFixed(1));
    setText(el.teleVel, Math.round(vel).toLocaleString('en-US'));
    setText(el.teleDr, dr.toFixed(1));
    const thr = stacked ? view.thrB : (useBooster ? view.thrB : view.thrS);
    setText(el.teleThr, String(Math.round(Math.max(0, Math.min(1.5, thr)) * 100)));
    el.thrFill.style.width = Math.min(100, Math.max(0, thr * 100)).toFixed(1) + '%';
    setText(el.teleEngB, String(view.cntB));
    setText(el.teleEngS, String(view.cntS));
    setText(el.vehShipData, `${view.shipAlt.toFixed(1)} km · ${Math.round(view.shipV)} m/s`);
    setText(el.vehBoosterData, `${view.boostAlt.toFixed(1)} km · ${Math.round(view.boostV)} m/s`);
    setClass(el.vehShip, 'on', sim.target === 'ship');
    setClass(el.vehBooster, 'on', sim.target === 'booster');

    /* ---- engines ---- */
    const shipTab = ui.engineGroup === 'ship';
    const levels = shipTab ? view.lvS : view.lvB;
    const pilots = shipTab ? view.plS : view.plB;
    const count = shipTab ? view.cntS : view.cntB;
    setText(el.engCount, String(count));
    const mode = sim.engineMode;
    $$('button[data-mode]', el.engineModeSeg).forEach(b => setClass(b, 'on', b.dataset.mode === mode));
    $$('button[data-group]', el.engineGroupSeg).forEach(b => setClass(b, 'on', b.dataset.group === ui.engineGroup));
    const dots = $$('.eng-dot', el.engDots);
    for (const b of dots) {
      const g = b.dataset.group;
      if (g !== ui.engineGroup) continue;
      const i = parseInt(b.dataset.i, 10);
      const lv = (g === 'booster' ? view.lvB : view.lvS)[i];
      const pl = (g === 'booster' ? view.plB : view.plS)[i];
      const st = engineStatus(lv, pl);
      if (b.dataset.st !== st) {
        b.dataset.st = st;
        b.classList.remove('off', 'prestart', 'igniting', 'on');
        b.classList.add(st);
      }
    }
    const info = ui.hover || ui.selected;
    const infoDef = info.group === 'booster' ? BOOSTER_ENGINES[info.idx] : SHIP_ENGINES[info.idx];
    const infoLv = (info.group === 'booster' ? view.lvB : view.lvS)[info.idx];
    const infoPl = (info.group === 'booster' ? view.plB : view.plS)[info.idx];
    const infoSt = engineStatus(infoLv, infoPl);
    setText(el.engInfoName, infoDef.name);
    setText(el.engInfoState, STATE_LABEL[infoSt]);
    if (el.engInfoState.dataset.st !== infoSt) {
      el.engInfoState.dataset.st = infoSt;
      el.engInfoState.className = 'estate ' + infoSt;
    }
    for (const b of dots) {
      const isSel = b.dataset.group === info.group && parseInt(b.dataset.i, 10) === info.idx;
      setClass(b, 'selected', isSel);
    }
    setText(el.engineHint, mode === 'manual'
      ? loc('手动模式：点击发动机单独点火 / 关机；轨迹仍由统一时间轴驱动。', 'Manual mode: click engines to ignite / shut down; trajectory still follows the unified timeline.')
      : loc('点击任意发动机可单独控制；自动时序按环分组依次启动。', 'Click any engine to toggle it; the auto timeline ignites ring by ring.'));
    // throttle/sliders hints on manual buttons
    setClass(el.engAllOn, 'hot', true);

    /* ---- effects sliders ---- */
    if (document.activeElement !== el.flameRange) { el.flameRange.value = Math.round(sim.flameGain * 100); setRangeFill(el.flameRange); setText(el.flameVal, Math.round(sim.flameGain * 100) + '%'); }
    if (document.activeElement !== el.smokeRange) { el.smokeRange.value = Math.round(sim.smokeDensity * 100); setRangeFill(el.smokeRange); setText(el.smokeVal, Math.round(sim.smokeDensity * 100) + '%'); }

    /* ---- chopstick arms ---- */
    const armManual = sim.armMode === 'manual';
    $$('button[data-mode]', el.armModeSeg).forEach(b => setClass(b, 'on', b.dataset.mode === sim.armMode));
    setClass(el.armSliders, 'locked', !armManual);
    setClass(el.armState, 'manual', armManual);
    let lVal, rVal, cVal, armLabel;
    if (armManual) {
      lVal = sim.armManual.left; rVal = sim.armManual.right; cVal = sim.armManual.carriage;
      armLabel = 'MANUAL';
    } else {
      lVal = view.armOpenL; rVal = view.armOpenR; cVal = (view.armCarriageY - 64) / 36;
      const avg = (lVal + rVal) * 0.5;
      armLabel = avg < 0.06 ? 'HOLD' : (avg > 0.68 ? 'SAFE' : 'RELEASE');
    }
    armMap.forEach(([rid, part, vid], k) => {
      const val = k === 0 ? lVal : k === 1 ? rVal : cVal;
      const inp = el[rid];
      if (!armManual && document.activeElement !== inp) inp.value = Math.round(Math.max(0, Math.min(1, val)) * 100);
      else if (armManual && document.activeElement !== inp) inp.value = Math.round(Math.max(0, Math.min(1, val)) * 100);
      setRangeFill(inp);
      setText(el[vid], Math.round(Math.max(0, Math.min(1, val)) * 100) + '%');
    });
    setText(el.armState, armLabel);
  }

  function initStaticUI() {
    setRangeFill(el.sepRange);
    setRangeFill(el.flameRange);
    setRangeFill(el.smokeRange);
    selArmInit();
    rebuildTimeline();
  }
  function selArmInit() {
    armMap.forEach(([rid]) => setRangeFill(el[rid]));
  }
  initStaticUI();

  return { update, toast, takeScreenshot };
}
