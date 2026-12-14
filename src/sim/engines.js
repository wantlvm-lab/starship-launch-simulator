import { BOOSTER_ENGINES, SHIP_ENGINES, MISSION } from '../config.js';

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const smootherstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function createAutoEngineState() {
  return {
    levels: { booster: new Float32Array(BOOSTER_ENGINES.length), ship: new Float32Array(SHIP_ENGINES.length) },
    pilot: { booster: new Uint8Array(BOOSTER_ENGINES.length), ship: new Uint8Array(SHIP_ENGINES.length) },
    thrBooster: 0, thrShip: 0, thrStack: 1,
    countBooster: 0, countShip: 0,
    boostback: 0, hotStage: 0
  };
}

/** Uniform stack throttle envelope (throttle bucket + hot-stage throttle-down). */
export function stackThrottleEnvelope(t, tSep) {
  let env = 1;
  // throttle bucket around max-Q
  env *= 1 - 0.26 * (smoothstep(48, 55, t) - smoothstep(64, 71, t));
  // hot-stage: booster throttles down while ship ignites
  env *= 1 - 0.55 * smoothstep(tSep - 1.6, tSep - 0.7, t);
  return env;
}

/** Ship throttle envelope (cutoff at SECO). */
export function shipThrottleEnvelope(t, tSeco) {
  return 1 - smoothstep(tSeco - 1.8, tSeco - 0.25, t);
}

/** Hot-stage venting window (0..1) around separation. */
export function hotStageIntensity(t, tSep) {
  const up = smoothstep(tSep - 2.05, tSep - 1.72, t);
  const down = 1 - smoothstep(tSep + 0.40, tSep + 1.10, t);
  return Math.min(up, down);
}

/** Water deluge intensity (0..1). */
export function delugeIntensity(t) {
  return smoothstep(-30, -28.4, t) * (1 - smoothstep(1.6, 4.6, t));
}

/** Booster ignition time (absolute mission seconds) for the given engine. */
export function boosterIgnTime(engine) { return engine.ignTime; }

/**
 * Compute the automatic (timeline-driven) engine state.
 * Every engine has an independent level, ignition ramp, shutdown and boostback relight.
 */
export function updateAutoEngineState(t, tSep, tSeco, out) {
  out.hotStage = hotStageIntensity(t, tSep);
  const env = stackThrottleEnvelope(t, tSep);
  const throttleDown = 1 - 0.55 * smoothstep(tSep - 1.6, tSep - 0.7, t);
  const prePilot = smoothstep(-10, -9.2, t);

  let sumB = 0, cntB = 0, bbMax = 0, lbMax = 0;
  for (let i = 0; i < BOOSTER_ENGINES.length; i++) {
    const e = BOOSTER_ENGINES[i];
    const ign = e.ignTime;
    const ramp = smoothstep(ign, ign + e.ramp, t);

    // main burn, throttling down through hot-staging, cutoff staggered by ring
    const cutEnd = tSep + (e.isCenter ? 0.45 : 0.10);
    const preCut = 1 - smoothstep(cutEnd - 0.75, cutEnd, t);
    let lvl = ramp * env * preCut;
    if (t > tSep - 2 && t < tSep + 1) {
      // during the hot-stage window the stack envelope already includes throttleDown
      lvl = ramp * env * preCut;
    }

    // boostback relight: center 3 engines only (after the RCS flip completes at tSep+7.4)
    let pilotBB = 0, pilotLB = 0;
    if (e.isCenter) {
      const bbStart = tSep + 7.8 + e.ringIndex * 0.08;
      const bb = smoothstep(bbStart, bbStart + 0.55, t) * (1 - smoothstep(tSep + 20.3, tSep + 21.0, t)) * 0.92;
      if (bb > lvl) lvl = bb;
      bbMax = Math.max(bbMax, bb);
      pilotBB = smoothstep(bbStart - 0.55, bbStart - 0.2, t) * (1 - smoothstep(bbStart, bbStart + 0.15, t));

      // landing burn: centre 3 engines relight for the final vertical descent and catch
      const lbStart = tSep + MISSION.boosterLandingBurnDt + e.ringIndex * 0.06;
      const lbEnd0 = tSep + MISSION.boosterCatchDt - 0.7;
      const lbEnd1 = tSep + MISSION.boosterCatchDt + 0.1;
      const lb = smoothstep(lbStart, lbStart + 0.55, t) * (1 - smoothstep(lbEnd0, lbEnd1, t)) * 0.92;
      if (lb > lvl) lvl = lb;
      lbMax = Math.max(lbMax, lb);
      pilotLB = smoothstep(lbStart - 0.55, lbStart - 0.2, t) * (1 - smoothstep(lbStart, lbStart + 0.15, t));
    }

    // igniter / chill pilot before ignition (terminal count), plus boostback / landing pre-start
    const pilotMain = prePilot * (1 - smoothstep(ign, ign + 0.15, t));
    out.pilot.booster[i] = Math.max(pilotMain, pilotBB, pilotLB) > 0.35 ? 1 : 0;

    out.levels.booster[i] = Math.max(0, Math.min(1, lvl));
    sumB += out.levels.booster[i];
    if (out.levels.booster[i] > 0.32) cntB++;
  }

  const shipPilotBase = smoothstep(tSep - 3.3, tSep - 2.85, t);
  const shipEnv = shipThrottleEnvelope(t, tSeco);
  let sumS = 0, cntS = 0;
  for (let i = 0; i < SHIP_ENGINES.length; i++) {
    const e = SHIP_ENGINES[i];
    const ign = tSep + e.ignOffset;
    const ramp = smoothstep(ign, ign + e.ramp, t);
    const lvl = ramp * shipEnv;
    const pilot = shipPilotBase * (1 - smoothstep(ign, ign + 0.15, t)) * (1 - smoothstep(tSep - 0.2, tSep + 0.4, t));
    out.pilot.ship[i] = (pilot > 0.35 && lvl < 0.05) ? 1 : 0;
    out.levels.ship[i] = Math.max(0, Math.min(1, lvl));
    sumS += out.levels.ship[i];
    if (out.levels.ship[i] > 0.32) cntS++;
  }

  out.thrBooster = sumB / BOOSTER_ENGINES.length;   // mean level across 33 engines
  out.thrShip = sumS / SHIP_ENGINES.length;         // mean level across 6 engines
  out.thrStack = env;
  out.countBooster = cntB;
  out.countShip = cntS;
  out.boostback = Math.max(bbMax, lbMax);
  return out;
}

/** Engine visual status derived from the level + pilot. */
export function engineStatus(level, pilot) {
  if (level >= 0.28) return 'on';
  if (level > 0.015) return 'igniting';
  if (pilot) return 'prestart';
  return 'off';
}

/** Auto arm pose at mission time t. Returns opening fractions and carriage height (m). */
export function autoArmPose(t, tSep = MISSION.defaultSep) {
  const tCatch = tSep + MISSION.boosterCatchDt;
  // after the booster boostback the carriage returns to catch height, then the
  // arms stay open until the booster arrives and close around it at the catch
  const lowered = smootherstep(tSep + 68, tSep + 84, t);
  const closed = smootherstep(tCatch - 1.0, tCatch + 1.2, t);
  const openL = smootherstep(-8.4, -6.3, t) * 0.88 * (1 - closed);
  const openR = smootherstep(-7.6, -5.5, t) * 0.84 * (1 - closed);
  const carriageY = 84 + 8.5 * smootherstep(-4.2, 4.5, t) - 20.5 * lowered; // catch height 72 m (below grid fins)
  return { openL, openR, carriageY };
}
