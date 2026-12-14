import { MISSION } from '../config.js';
import { clamp, smoothstep, smootherstep } from './engines.js';

const DT = 0.05;
const STACK_L = MISSION.stackOffset;      // booster base → ship engine plane (m)
const BOOSTER_COM = 35.0;                 // booster centre-of-mass height above engine plane (m)

/* Visual-scale hot-staging choreography (world metres / seconds after separation).
 * The compressed visual altitude mapping has a tiny derivative (~0.02) at staging,
 * so the near-field separation is integrated directly in visual space at true
 * rocket scale.  Everything stays a pure function of mission time.               */
const VIS = {
  shipA0: 0.22, shipABoost: 12.0, shipTau: 3.6, gShip: 0.28,
  flip0: 3.4, flip1: 7.4,                 // RCS flip about the booster CoM
  bb0: 7.8, bb1: 21.0, gBoost: 0.0
};

const BB_ENV_INTEGRAL = (() => {          // ∫ boostback envelope dτ (seconds of full-throttle burn)
  let s = 0;
  for (let i = 0; i < 600; i++) s += bbEnvelopePhys(i * DT) * DT;
  return s;
})();

function gammaStack(tau) {
  // flight-path angle above the horizon: starts vertical, gravity-turn towards downrange
  return (90 - 46 * (1 - Math.exp(-Math.max(tau, 0) / 58))) * Math.PI / 180;
}
function accStack(tau) {
  return 3.2 + 24.0 * (1 - Math.exp(-tau / 34)) + 5.0 * tau / 100;
}
function accShip(tau) {
  return 5.5 + 12.0 * (1 - Math.exp(-Math.max(tau, 0) / 36));
}
function gammaShip(tau, g0) {
  const gEnd = 21 * Math.PI / 180;
  return g0 - (g0 - gEnd) * (1 - Math.exp(-Math.max(tau, 0) / 80));
}
function bbEnvelopePhys(tau) {
  return smoothstep(VIS.bb0, VIS.bb0 + 0.5, tau) * (1 - smoothstep(VIS.bb1 - 0.7, VIS.bb1, tau));
}

function interp(table, t) {
  const n = table.length;
  if (t <= table[0].t) return { ...table[0] };
  if (t >= table[n - 1].t) return { ...table[n - 1] };
  const f = (t - table[0].t) / DT;
  const i = Math.min(n - 2, Math.max(0, Math.floor(f)));
  const u = f - i;
  const a = table[i], b = table[i + 1];
  const out = {};
  for (const k in a) out[k] = a[k] + (b[k] - a[k]) * u;
  out.t = t;
  return out;
}

function hermite(u, p0, m0, p1, m1) {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1;
}
function hermiteD(u, p0, m0, p1, m1) {
  const u2 = u * u;
  return (6 * u2 - 6 * u) * p0 + (3 * u2 - 4 * u + 1) * m0 + (-6 * u2 + 6 * u) * p1 + (3 * u2 - 2 * u) * m1;
}

/* --------------------------------------------------------------------------
 *  Monotone trapezoidal-velocity return profile (physical telemetry only).
 *  Drives one axis from p0 (km) with initial velocity v0 (km/s) to 0 (km)
 *  in D seconds with zero final velocity.  A short smootherstep ramp up to a
 *  constant cruise velocity and a matching ramp down produce a smooth,
 *  overshoot-free descent whose peak speed stays close to |p0| / D — far
 *  lower than a cubic Hermite fit for large separations (tSep = 125 s).
 * ------------------------------------------------------------------------ */
const TRAP_RAMP = 0.08;                    // fraction of D used for each velocity ramp

/** ∫₀ᵘ smootherstep(a, b, s) ds, closed form (a=0 or b-a = width). */
function integralSmoothstep(a, b, u) {
  if (u <= a) return 0;
  if (u >= b) return (b - a) * 0.5 + (u - b);
  const k = (u - a) / (b - a);
  return (b - a) * (k ** 6 - 3 * k ** 5 + 2.5 * k ** 4);
}

/** Smooth trapezoidal velocity profile in normalised time u ∈ [0,1]. */
function trapState(u, p0, v0, D) {
  const r = TRAP_RAMP;
  const uc = Math.min(1, Math.max(0, u));
  const s1 = smootherstep(0, r, uc);
  const s2 = smootherstep(1 - r, 1, uc);
  const rampInt = integralSmoothstep(0, r, uc) - integralSmoothstep(1 - r, 1, uc);
  const stayInt = uc - integralSmoothstep(0, r, uc);
  // cruise velocity (in p-units / second) that lands exactly on 0 at u = 1
  const c = (-p0 / D - v0 * (r * 0.5)) / (1 - r);
  const pos = p0 + D * (v0 * stayInt + c * rampInt);
  const vel = v0 * (1 - s1) + c * (s1 - s2);
  return { pos, vel: vel * 1000 };   // pos in km, vel in m/s
}

/* Return-to-launch-site visual profile for the booster after the boostback burn.
 *  · hermite glide back over the pad while flipping upright (rot → 2π)
 *  · vertical landing descent (quadratic ease-out) to the launch mount
 *  · chopsticks close at tau = MISSION.boosterCatchDt                       */
function boosterReturnState(tau, s) {
  const appTau = MISSION.boosterApproachDt, catchTau = MISSION.boosterCatchDt;
  const COM = BOOSTER_COM, holdY = MISSION.holdY, appBase = MISSION.boosterApproachY;
  const vApp = 2 * (appBase - holdY) / (catchTau - appTau);
  if (tau < appTau) {
    const D = appTau - VIS.bb1;
    const u = clamp((tau - VIS.bb1) / D, 0, 1);
    const appCy = appBase + COM;
    const cx = hermite(u, s.cx, D * s.vx, 0, 0);
    const cy = hermite(u, s.cy, D * s.vy, appCy, D * -vApp);
    const vx = hermiteD(u, s.cx, D * s.vx, 0, 0) / D;
    const vy = hermiteD(u, s.cy, D * s.vy, appCy, D * -vApp) / D;
    const rot = s.rot + (2 * Math.PI - s.rot) * smootherstep(24, 80, tau);
    const nose = { x: -Math.sin(rot), y: Math.cos(rot) };
    return { bx: cx - nose.x * COM, by: cy - nose.y * COM, rot, cx, cy, vx, vy };
  }
  if (tau < catchTau) {
    const u = (tau - appTau) / (catchTau - appTau);
    const by = holdY + (appBase - holdY) * (1 - u) * (1 - u);
    return { bx: 0, by, rot: 2 * Math.PI, cx: 0, cy: by + COM, vx: 0, vy: -vApp * (1 - u) };
  }
  return { bx: 0, by: holdY, rot: 2 * Math.PI, cx: 0, cy: holdY + COM, vx: 0, vy: 0 };
}

/**
 * Unified, deterministic simulated trajectory for stack / ship / booster.
 * Everything is a pure function of simulated mission time t and the separation time.
 *
 * Two parallel representations:
 *  - physical tables (alt / downrange km, m/s) feed the SIM telemetry panels
 *  - a visual post-separation table integrates true-scale near-field kinematics:
 *      · ship ignites while still stacked, then pulls away nose-first along its axis
 *      · booster cuts off, coasts, flips 180° around its centre of mass on RCS,
 *        relights its centre 3 engines pointing retrograde (boostback) and heads
 *        back toward the launch site before descending
 * The physical booster return uses a smooth trapezoidal velocity profile
 * (trapState) so the telemetry peak stays close to the minimum needed to cover
 * the return distance in the available time, without cubic overshoot.
 * NOTE: this is a synthetic demonstration profile, not real flight dynamics.
 */
export class Trajectory {
  constructor(tSep) {
    this.tMax = MISSION.tMax;
    this.tLiftoff = MISSION.tLiftoff;
    this.rebuild(tSep);
  }

  /**
   * Rebuild every trajectory table for a given separation time (clamped to
   * MISSION.sepMin..sepMax).  All tables are deterministic pure functions of t.
   * @param {number} tSepRaw separation time in mission seconds
   * @returns {Trajectory}
   */
  rebuild(tSepRaw) {
    const tSep = clamp(tSepRaw, MISSION.sepMin, MISSION.sepMax);
    this.tSep = tSep;
    this.tSeco = Math.min(this.tMax - MISSION.secoLead, tSep + MISSION.secoOffset);
    const tL = this.tLiftoff;

    /* ---- stack ascent: liftoff → separation ---- */
    const stack = [];
    const nStack = Math.max(1, Math.round((tSep - tL) / DT));
    let alt = 0, dr = 0, v = 0; // m, m, m/s
    for (let i = 0; i <= nStack; i++) {
      const tau = i * DT;
      const g = gammaStack(tau);
      stack.push({
        t: tL + tau, alt: alt / 1000, dr: dr / 1000, v,
        gamma: g, tilt: Math.PI / 2 - g,
        vx: v * Math.cos(g), vy: v * Math.sin(g)
      });
      if (i < nStack) {
        const gm = gammaStack(tau + DT * 0.5);
        const am = accStack(tau + DT * 0.5);
        const vm = v + 0.5 * am * DT;
        dr += vm * Math.cos(gm) * DT;
        alt += vm * Math.sin(gm) * DT;
        v += am * DT;
      }
    }
    this.stackTable = stack;
    const seed = stack[stack.length - 1];
    this.sepGamma = seed.gamma;
    this.sepAltKm = seed.alt;
    this.sepDrKm = seed.dr;
    this.sepV = seed.v;

    /* ---- ship physical trajectory: separation → end ---- */
    // seeded at the shared separation state so telemetry is continuous;
    // the 72.3 m stack-height offset is applied in the visual trajectory below
    const ship = [];
    {
      let a = seed.alt;
      let x = seed.dr;
      let sv = seed.v;
      const g0 = seed.gamma;
      const n = Math.round((this.tMax - tSep) / DT);
      for (let i = 0; i <= n; i++) {
        const tau = i * DT;
        const g = gammaShip(tau, g0);
        ship.push({
          t: tSep + tau, alt: a, dr: x, v: sv, gamma: g, tilt: Math.PI / 2 - g,
          vx: sv * Math.cos(g), vy: sv * Math.sin(g)
        });
        if (i < n) {
          const gm = gammaShip(tau + DT * 0.5, g0);
          const am = accShip(tau + DT * 0.5);
          const vm = sv + 0.5 * am * DT;
          x += vm * Math.cos(gm) * DT / 1000;
          a += vm * Math.sin(gm) * DT / 1000;
          sv += am * DT;
        }
      }
      this.shipTable = ship;
    }

    /* ---- booster physical trajectory: coast → boostback burn → RTLS descent → catch ---- */
    // boostback impulse scales with separation velocity so the booster reverses
    // its downrange motion for any configurable separation time (85–125 s)
    const bbPhys = (1.015 * seed.v) / BB_ENV_INTEGRAL;
    const booster = [];
    {
      let a = seed.alt, x = seed.dr;
      let vx = seed.vx, vy = seed.vy;
      const retroX = -Math.cos(seed.gamma), retroY = -Math.sin(seed.gamma);
      const n = Math.round((this.tMax - tSep) / DT);
      const Dret = MISSION.boosterCatchDt - VIS.bb1;
      const catchTau = MISSION.boosterCatchDt;
      let ret = null;
      for (let i = 0; i <= n; i++) {
        const tau = i * DT;
        let ra = a, rx = x, rvx = vx, rvy = vy;
        if (tau > VIS.bb1 + 1e-9) {
          if (!ret) ret = { a, x, vx, vy };
          const u = clamp((tau - VIS.bb1) / Dret, 0, 1);
          const pa = trapState(u, ret.a, ret.vy / 1000, Dret);
          const px = trapState(u, ret.x, ret.vx / 1000, Dret);
          ra = pa.pos; rx = px.pos; rvy = pa.vel; rvx = px.vel;
          if (tau >= catchTau - 1e-9) { ra = 0; rx = 0; rvx = 0; rvy = 0; }
        }
        const speed = Math.hypot(rvx, rvy);
        const gv = speed > 1e-6 ? Math.atan2(rvy, rvx) : 0;
        const bb = bbEnvelopePhys(tau);
        booster.push({
          t: tSep + tau, alt: ra, dr: rx, v: speed, vx: rvx, vy: rvy,
          gamma: gv, tilt: Math.PI / 2 - gv, bb
        });
        if (i < n && tau < VIS.bb1 - 1e-9) {
          const tm = tau + DT * 0.5;
          const bbM = bbEnvelopePhys(tm) * bbPhys;
          vx += retroX * bbM * DT;
          vy += (retroY * bbM - 9.4) * DT;
          x += vx * DT / 1000;
          a += vy * DT / 1000;
          if (a <= 0) { a = 0; vx = 0; vy = 0; }
        }
      }
      this.boosterTable = booster;
    }

    /* ---- visual post-separation trajectories (true-scale near field) ---- */
    const prev = stack[Math.max(0, stack.length - 2)];
    const pA = visualBase(prev.alt, prev.dr);
    const p0 = visualBase(seed.alt, seed.dr);
    const dtv = Math.max(DT, seed.t - prev.t);
    const v0x = (p0.x - pA.x) / dtv, v0y = (p0.y - pA.y) / dtv;

    const g0 = seed.gamma;
    const phi0 = g0 - Math.PI / 2;
    // scale the visual boostback impulse with the local visual flight speed
    const bbAccelVis = (1.42 * Math.hypot(v0x, v0y)) / BB_ENV_INTEGRAL;
    const angV0 = Math.atan2(v0y, v0x);
    const ux = Math.cos(g0), uy = Math.sin(g0);

    // ship state (base = engine exit plane)
    let sx = p0.x + ux * STACK_L, sy = p0.y + uy * STACK_L;
    let svx = v0x, svy = v0y;
    // booster state tracked at its centre of mass
    let cx = p0.x + ux * BOOSTER_COM, cy = p0.y + uy * BOOSTER_COM;
    let bvx = v0x, bvy = v0y;
    let phi = phi0;

    const visTable = [];
    const nVis = Math.round((this.tMax - tSep) / DT);
    let retState = null;   // captured at the end of the boostback burn
    for (let i = 0; i <= nVis; i++) {
      const tau = i * DT;
      let bx, by, brot, bvxRec, bvyRec, flipK, bbK;
      const theta = g0 + (Math.atan2(svy, svx) - angV0);   // nose follows the gravity-turn velocity
      if (tau <= VIS.bb1 + 1e-9) {
        retState = { tau, cx, cy, vx: bvx, vy: bvy, rot: phi };
        const noseB = { x: -Math.sin(phi), y: Math.cos(phi) };
        bx = cx - noseB.x * BOOSTER_COM; by = cy - noseB.y * BOOSTER_COM;
        brot = phi; bvxRec = bvx; bvyRec = bvy;
        flipK = smootherstep(VIS.flip0, VIS.flip1, tau);
        bbK = smoothstep(VIS.bb0, VIS.bb0 + 0.5, tau) * (1 - smoothstep(VIS.bb1 - 0.7, VIS.bb1, tau));
      } else {
        const rs = boosterReturnState(tau, retState);
        bx = rs.bx; by = rs.by; brot = rs.rot; bvxRec = rs.vx; bvyRec = rs.vy;
        flipK = 1; bbK = 0;
      }
      visTable.push({
        t: tSep + tau,
        sx, sy, srot: theta - Math.PI / 2, svx, svy,
        bx, by, brot, bvx: bvxRec, bvy: bvyRec,
        flip: flipK, bb: bbK,
        sep: Math.hypot(sx - bx, sy - by)
      });
      if (i === nVis) break;

      const tm = tau + DT * 0.5;
      // --- ship: thrust along its axis + gentle visual gravity turn ---
      const thetaM = g0 + (Math.atan2(svy, svx) - angV0);
      const as = VIS.shipA0 + VIS.shipABoost * Math.exp(-tm / VIS.shipTau);
      const axS = as * Math.cos(thetaM), ayS = as * Math.sin(thetaM) - VIS.gShip;
      sx += svx * DT + 0.5 * axS * DT * DT;
      sy += svy * DT + 0.5 * ayS * DT * DT;
      svx += axS * DT; svy += ayS * DT;

      // --- booster: RCS flip about CoM, then retrograde boostback burn ---
      if (tau < VIS.bb1 - 1e-9) {
        const kflip = smootherstep(VIS.flip0, VIS.flip1, tm);
        const phiNew = phi0 + Math.PI * kflip;
        const noseN = { x: -Math.sin(phiNew), y: Math.cos(phiNew) };
        const bbM = smoothstep(VIS.bb0, VIS.bb0 + 0.5, tm) * (1 - smoothstep(VIS.bb1 - 0.7, VIS.bb1, tm));
        const ab = bbAccelVis * bbM;
        const axB = noseN.x * ab, ayB = noseN.y * ab - VIS.gBoost;
        cx += bvx * DT + 0.5 * axB * DT * DT;
        cy += bvy * DT + 0.5 * ayB * DT * DT;
        bvx += axB * DT; bvy += ayB * DT;
        phi = phiNew;
      }
    }
    this.visTable = visTable;
    this.vis = VIS;
    return this;
  }

  /**
   * Sample the physical (telemetry) state at mission time t.
   * Before separation ship and booster share the stack state.
   * @param {number} t mission time (s, relative to liftoff)
   * @returns {{t:number,tSep:number,tSeco:number,stacked:boolean,ship:object,booster:object,stack:object}}
   */
  sample(t) {
    const tSep = this.tSep;
    if (t <= this.tLiftoff) {
      const zero = { t, alt: 0, dr: 0, v: 0, gamma: Math.PI / 2, tilt: 0, vx: 0, vy: 0 };
      return { t, tSep, tSeco: this.tSeco, stacked: true, ship: zero, booster: zero, stack: zero };
    }
    if (t < tSep) {
      const s = interp(this.stackTable, t);
      return { t, tSep, tSeco: this.tSeco, stacked: true, ship: s, booster: s, stack: s };
    }
    const sh = interp(this.shipTable, t);
    const bo = interp(this.boosterTable, t);
    return { t, tSep, tSeco: this.tSeco, stacked: false, ship: sh, booster: bo, stack: sh };
  }

  /**
   * World-space visual pose (metres) for the rocket groups, continuous across
   * separation: ship.base starts one stack length ahead of booster.base and both
   * attitudes match the stack tilt exactly at t = tSep.
   * @param {number} t mission time (s)
   * @returns {{stacked:boolean,flipK:number,bbK:number,sepDist:number,ship:object,booster:object}}
   */
  visualPose(t) {
    const tSep = this.tSep;
    if (t <= tSep) {
      const st = t <= this.tLiftoff
        ? { alt: 0, dr: 0, gamma: Math.PI / 2 }
        : interp(this.stackTable, Math.min(t, tSep));
      const base = visualBase(st.alt, st.dr);
      const rot = st.gamma - Math.PI / 2;
      const ux = Math.cos(st.gamma), uy = Math.sin(st.gamma);
      return {
        stacked: true, flipK: 0, bbK: 0, sepDist: STACK_L,
        ship: { x: base.x + ux * STACK_L, y: base.y + uy * STACK_L, rot },
        booster: { x: base.x, y: base.y, rot }
      };
    }
    const r = interp(this.visTable, Math.min(t, this.tMax));
    return {
      stacked: false, flipK: r.flip, bbK: r.bb, sepDist: r.sep,
      ship: { x: r.sx, y: r.sy, rot: r.srot },
      booster: { x: r.bx, y: r.by, rot: r.brot }
    };
  }
}

/** Convert simulated km (altitude, downrange) to compressed visual world metres. */
export function visScalar(km) {
  const a = Math.max(0, km);
  return MISSION.visA * Math.sqrt(a) + MISSION.visB * a;
}

/** Rocket root position (engine exit plane) in world space. */
export function visualBase(altKm, drKm) {
  return { x: visScalar(drKm), y: MISSION.holdY + visScalar(altKm), z: 0 };
}

/** 0 at sea-level dusk, 1 in space (used for sky, fog, plume expansion). */
export function spaceFactor(altKm) {
  return smoothstep(12, 72, altKm);
}
