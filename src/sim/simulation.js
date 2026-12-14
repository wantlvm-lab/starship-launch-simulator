import { MISSION, BOOSTER_ENGINES, SHIP_ENGINES, SPEEDS } from '../config.js';
import { Trajectory } from './trajectory.js';
import {
  createAutoEngineState, updateAutoEngineState, autoArmPose,
  clamp
} from './engines.js';

/**
 * Central simulator state. All mission progression is driven by a single
 * simulated time `t`. Every visual is a pure function of (t, configuration,
 * manual overrides), so pause / reverse / fast-forward / seek stay consistent.
 */
export class Simulation {
  constructor() {
    // small touch devices start at medium quality to keep the frame rate smooth
    const compactTouch = typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(pointer: coarse)').matches
      && Math.min(window.innerWidth, window.innerHeight) < 700;
    this.quality = compactTouch ? 'medium' : 'high';
    this.autoEngine = createAutoEngineState();
    this.manualTargets = {
      booster: new Uint8Array(BOOSTER_ENGINES.length),
      ship: new Uint8Array(SHIP_ENGINES.length)
    };
    this.manualLevels = {
      booster: new Float32Array(BOOSTER_ENGINES.length),
      ship: new Float32Array(SHIP_ENGINES.length)
    };
    this.reset({ keepQuality: true, autoplay: true });
  }

  /* ------------------------------------------------------------------ */
  reset(opts = {}) {
    this.t = MISSION.tMin;
    this.playing = opts.autoplay ?? false;
    this.direction = 1;
    this.speed = 1;
    this.tSep = MISSION.defaultSep;
    this.trajectory = new Trajectory(this.tSep);
    this.tSeco = this.trajectory.tSeco;

    this.cinematic = true;
    this.cameraMode = 'wide';
    this.target = 'ship';

    this.engineMode = 'auto';
    this.manualTargets.booster.fill(0);
    this.manualTargets.ship.fill(0);
    this.manualLevels.booster.fill(0);
    this.manualLevels.ship.fill(0);

    this.armMode = 'auto';
    this.armManual = { left: 0, right: 0, carriage: (84 - 64) / 36 };

    this.flameGain = 1;
    this.smokeDensity = 1;

    if (!opts.keepQuality) this.quality = 'high';
    updateAutoEngineState(this.t, this.tSep, this.tSeco, this.autoEngine);
  }

  /* ------------------------------------------------------------------ */
  /* Time & transport                                                    */
  /* ------------------------------------------------------------------ */
  advance(dtReal) {
    const dt = Math.min(0.05, Math.max(0, dtReal));

    // manual engines ramp on real time (so they also respond while paused)
    if (this.engineMode === 'manual') {
      const step = dt / 0.36;
      for (const g of ['booster', 'ship']) {
        const tgt = this.manualTargets[g], lvl = this.manualLevels[g];
        for (let i = 0; i < lvl.length; i++) {
          const diff = tgt[i] - lvl[i];
          lvl[i] = Math.abs(diff) <= step ? tgt[i] : lvl[i] + Math.sign(diff) * step;
        }
      }
    }

    if (this.playing) {
      let nt = this.t + this.direction * this.speed * dt;
      if (nt >= MISSION.tMax) { nt = MISSION.tMax; this.playing = false; }
      if (nt <= MISSION.tMin) { nt = MISSION.tMin; this.playing = false; }
      this.t = nt;
    }

    updateAutoEngineState(this.t, this.tSep, this.tSeco, this.autoEngine);
  }

  play() {
    if (this.direction > 0 && this.t >= MISSION.tMax - 1e-3) this.t = MISSION.tMin;
    if (this.direction < 0 && this.t <= MISSION.tMin + 1e-3) this.t = MISSION.tMax;
    this.playing = true;
  }
  pause() { this.playing = false; }
  togglePlay() { if (this.playing) this.pause(); else this.play(); }

  toggleReverse() {
    const nd = -this.direction;
    if (nd < 0 && this.t <= MISSION.tMin + 0.01) this.t = MISSION.tMax;
    if (nd > 0 && this.t >= MISSION.tMax - 0.01) this.t = MISSION.tMin;
    this.direction = nd;
  }
  setDirection(d) { this.direction = d >= 0 ? 1 : -1; }

  seek(t) {
    this.t = clamp(t, MISSION.tMin, MISSION.tMax);
    if (this.playing && (this.t >= MISSION.tMax || this.t <= MISSION.tMin)) this.playing = false;
  }
  step(dt) {
    this.seek(this.t + dt);
    // stepping pauses playback for inspection
    this.playing = false;
  }

  setSpeed(s) {
    this.speed = SPEEDS.includes(s) ? s : clamp(s, SPEEDS[0], SPEEDS[SPEEDS.length - 1]);
  }

  setSeparationTime(sec) {
    const v = clamp(Math.round(sec), MISSION.sepMin, MISSION.sepMax);
    if (v === this.tSep) return;
    this.tSep = v;
    this.trajectory.rebuild(v);
    this.tSeco = this.trajectory.tSeco;
    updateAutoEngineState(this.t, this.tSep, this.tSeco, this.autoEngine);
  }

  /* ------------------------------------------------------------------ */
  /* Visual effect settings                                              */
  /* ------------------------------------------------------------------ */
  setFlameGain(v) { this.flameGain = clamp(v, 0, 1.5); }
  setSmokeDensity(v) { this.smokeDensity = clamp(v, 0, 2); }

  /* ------------------------------------------------------------------ */
  /* Cameras                                                             */
  /* ------------------------------------------------------------------ */
  setCameraMode(mode) {
    this.cinematic = false;
    this.cameraMode = mode;
  }
  setCinematic(on) {
    if (this.cinematic === !!on) return;
    this.cinematic = !!on;
    if (!this.cinematic) this.cameraMode = 'free';
  }
  setTarget(t) { this.target = t === 'booster' ? 'booster' : 'ship'; }
  toggleTarget() { this.setTarget(this.target === 'ship' ? 'booster' : 'ship'); }

  /* ------------------------------------------------------------------ */
  /* Engines — manual ignition override                                  */
  /* ------------------------------------------------------------------ */
  enterManualEngines() {
    if (this.engineMode === 'manual') return;
    // snapshot current auto state so nothing jumps when taking manual control
    for (const g of ['booster', 'ship']) {
      const auto = this.autoEngine.levels[g];
      const tgt = this.manualTargets[g], lvl = this.manualLevels[g];
      for (let i = 0; i < auto.length; i++) {
        lvl[i] = auto[i];
        tgt[i] = auto[i] > 0.05 ? 1 : 0;
      }
    }
    this.engineMode = 'manual';
  }
  setEngineMode(mode) {
    if (mode === 'manual') this.enterManualEngines();
    else this.engineMode = 'auto';
  }
  toggleEngine(group, idx) {
    this.enterManualEngines();
    const arr = this.manualTargets[group];
    if (!arr || idx < 0 || idx >= arr.length) return;
    arr[idx] = arr[idx] ? 0 : 1;
  }
  setEngine(group, idx, on) {
    this.enterManualEngines();
    const arr = this.manualTargets[group];
    if (arr && idx >= 0 && idx < arr.length) arr[idx] = on ? 1 : 0;
  }
  setAllEngines(group, on) {
    this.enterManualEngines();
    const arr = this.manualTargets[group];
    if (arr) arr.fill(on ? 1 : 0);
  }

  /* ------------------------------------------------------------------ */
  /* Chopstick arms — manual control                                     */
  /* ------------------------------------------------------------------ */
  enterManualArms() {
    if (this.armMode === 'manual') return;
    const a = autoArmPose(this.t, this.tSep);
    this.armManual = {
      left: a.openL, right: a.openR,
      carriage: clamp((a.carriageY - 64) / 36, 0, 1)
    };
    this.armMode = 'manual';
  }
  setArmMode(mode) {
    if (mode === 'manual') this.enterManualArms();
    else this.armMode = 'auto';
  }
  setArmManual(part, val) {
    this.enterManualArms();
    if (part in this.armManual) this.armManual[part] = clamp(val, 0, 1);
  }
}
