import { Simulation } from './sim/simulation.js';
import { Simulator } from './three/Simulator.js';
import { createUI } from './ui/ui.js';
import { preloadAssets } from './assets.js';
import { applyStaticI18n } from './i18n.js';

applyStaticI18n();

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const nextFrame = () => new Promise(r => requestAnimationFrame(r));

async function boot() {
  const bootEl = $('#boot');
  const bar = $('#bootBar');
  const pctEl = $('#bootPct');
  const statusEl = $('#bootStatus');
  const setBoot = (pct, label) => {
    if (bar) bar.style.width = pct + '%';
    if (pctEl) pctEl.textContent = Math.round(pct) + '%';
    if (statusEl && label) statusEl.textContent = label;
  };

  setBoot(6, 'INITIALIZING RENDERER');
  await nextFrame(); await nextFrame();

  const canvas = $('#scene');
  let sim, simulator, ui;
  try {
    // 1 — mission configuration & state model
    setBoot(14, 'LOADING MISSION PROFILE');
    await sleep(120);
    sim = new Simulation();

    // 2 — high-fidelity GLB vehicles + NASA Earth textures (reusable asset library)
    setBoot(24, 'LOADING STARSHIP · SUPER HEAVY · EARTH ASSETS');
    await nextFrame();
    const assets = await preloadAssets((done, total, label) => {
      setBoot(24 + 40 * (done / total), `LOADING ASSETS ${done}/${total} · ${label}`);
    });

    // 3 — 3D world, materials, shaders, launch complex
    setBoot(68, 'ASSEMBLING STARBASE · SHADERS · EARTH GLOBE');
    await nextFrame();
    simulator = new Simulator(canvas, sim, assets);

    // 4 — mission-control UI
    setBoot(80, 'LINKING TELEMETRY & CONTROL PANELS');
    await nextFrame();
    ui = createUI(sim, simulator);
    setBoot(90, 'CALIBRATING SHADERS');
    try { await document.fonts.ready; } catch (e) { /* fonts optional */ }
    await sleep(140);

    setBoot(100, 'LAUNCH SIMULATION READY');
    await sleep(180);
  } catch (err) {
    console.error(err);
    if (statusEl) statusEl.textContent = 'BOOT FAILED · ' + (err && err.message ? err.message : err);
    return;
  }

  const state = { sim, simulator, ui, ready: false };
  window.__sim = state;

  // first rendered frame before the boot screen fades away
  let last = performance.now();
  let frames = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    let view;
    try {
      view = simulator.update(dt);
      ui.update(view);
    } catch (err) {
      console.error('[loop]', err);
      return;
    }
    window.__view = view;
    frames++;
    if (frames === 2) {
      state.ready = true;
      setTimeout(() => bootEl.classList.add('done'), 120);
    }
  }
  requestAnimationFrame(loop);
}

boot();
