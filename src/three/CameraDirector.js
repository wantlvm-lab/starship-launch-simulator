import * as THREE from '../../vendor/three.module.js';
import { OrbitControls } from '../../vendor/addons/controls/OrbitControls.js';
import { V, clamp, lerp, smoothstep, easeInOut } from './geometry.js';
import { MISSION } from '../config.js';

const DEG = 180 / Math.PI;

/* --------------------------------------------------------------------------
 *  Helpers
 * ------------------------------------------------------------------------ */
function tracked(frame) {
  if (frame.stacked) return frame.stack;
  return frame.target === 'booster' ? frame.booster : frame.ship;
}
function localToWorld(base, quat, x, y, z) {
  return V(x, y, z).applyQuaternion(quat).add(base);
}
function camDistFov(halfH, dist, min, max) {
  return clamp(2 * Math.atan(halfH / Math.max(1, dist)) * DEG, min, max);
}

/* --------------------------------------------------------------------------
 *  Cinematic shot list & poses (all deterministic functions of mission time)
 * ------------------------------------------------------------------------ */
export function getCineShots(tSep) {
  return [
    { id: 'establish', num: 1, start: -1e9, end: -10,   blend: 0, zh: '发射场全景', en: 'PAD ESTABLISHING', fn: poseEstablish, shake: 0 },
    { id: 'tower',     num: 2, start: -10,   end: -3.4,  blend: 1.8, zh: '机械臂待命与释放', en: 'CHOPSTICK RELEASE', fn: poseTowerCine },
    { id: 'engines',   num: 3, start: -3.4,  end: -0.2,  blend: 0,   zh: '33 台猛禽点火', en: 'IGNITION · ENGINE BAY', fn: poseEnginesCine, shake: 1.0 },
    { id: 'liftoff',   num: 4, start: -0.2,  end: 7.5,   blend: 0,   zh: '起飞 · 水汽与烈焰', en: 'LIFTOFF', fn: poseLiftoffCine, shake: 0.55 },
    { id: 'ascent',    num: 5, start: 7.5,   end: 50,    blend: 1.0, zh: '上升追踪', en: 'ASCENT TRACK', fn: poseAscentCine, shake: 0.15 },
    { id: 'high',      num: 6, start: 50,    end: tSep - 7.5, blend: 1.6, zh: '高空飞行', en: 'HIGH ALTITUDE', fn: poseHighCine, shake: 0.1 },
    { id: 'staging',   num: 7, start: tSep - 7.5, end: tSep + 7.6, blend: 0.45, zh: '级间热分离', en: 'HOT-STAGING & SEPARATION', fn: poseStagingCine, shake: 0.28 },
    { id: 'boostback', num: 8, start: tSep + 7.6, end: tSep + 24, blend: 1.2, zh: '助推器返航点火', en: 'BOOSTBACK BURN', fn: poseBoostbackCine, shake: 0.22 },
    { id: 'ship',      num: 9, start: tSep + 24, end: tSep + 88, blend: 1.4, zh: '星舰二级飞行', en: 'SHIP ASCENT', fn: poseShipCine, shake: 0.08 },
    { id: 'catch',     num: 10, start: tSep + 88, end: 1e9, blend: 0, zh: '助推器回收 · 筷子捕获', en: 'BOOSTER CATCH', fn: poseCatchCine, shake: 0.16 }
  ];
}

export function getShotInfo(t, tSep) {
  const shots = getCineShots(tSep);
  for (const s of shots) if (t >= s.start && t < s.end) return s;
  return shots[shots.length - 1];
}

function poseEstablish(frame, t) {
  // static establishing frame for the first 20 s (T-30 → T-10): the camera and
  // ocean horizon do not move at all before the countdown sequence begins
  return {
    pos: V(92, 28, 150),
    target: V(0, 79, 0),
    fov: 45
  };
}

function poseTowerCine(frame, t) {
  const u = easeInOut(clamp((t + 10.0) / 6.6, 0, 1));
  return {
    pos: V(lerp(-34, -13, u), lerp(101, 89, u), lerp(44, 35, u)),
    target: V(lerp(-2, 0, u), lerp(86, 81, u), 0),
    fov: lerp(41, 44, u)
  };
}

function poseEnginesCine(frame, t) {
  const base = frame.booster.pos, q = frame.booster.quat;
  const u = clamp((t + 3.4) / 3.2, 0, 1);
  const off = V(lerp(3.9, 3.1, u), lerp(-14.4, -12.9, u), lerp(5.1, 4.4, u));
  const tgtL = V(0, lerp(1.9, 1.5, u), 0);
  return {
    pos: off.applyQuaternion(q).add(base),
    target: tgtL.applyQuaternion(q).add(base),
    fov: lerp(52, 48, u)
  };
}

function poseLiftoffCine(frame, t) {
  const u = smoothstep(-0.2, 7.5, t);
  const st = frame.stacked ? frame.stack : frame.ship;
  const topY = st.top.y;
  const pos = V(lerp(80, 72, u), lerp(4.4, 3.4, u), lerp(172, 198, u));
  // pan upward with the rocket while keeping the pad and smoke field in frame
  const rise = Math.max(0, topY - 142);
  const target = V(frame.booster.pos.x * 0.45, 74 + 0.5 * rise, 0);
  const dist = pos.distanceTo(target);
  const halfH = 78 + 0.5 * rise + 12 * u;
  return { pos, target, fov: clamp(2 * Math.atan(halfH / dist) * DEG, 22, 56) };
}

function poseAscentCine(frame, t) {
  const u = easeInOut(clamp((t - 7.5) / 42.5, 0, 1));
  const st = frame.stacked ? frame.stack : frame.ship;
  const R = 204 - 22 * u, az = 0.52 - 0.24 * u, hy = 24 - 34 * u;
  const target = localToWorld(st.pos, st.quat, 0, 44, 0);
  const off = V(Math.sin(az) * R, hy, Math.cos(az) * R).applyQuaternion(st.quat);
  return { pos: target.clone().add(off), target, fov: 45 };
}

function poseHighCine(frame, t) {
  const total = Math.max(1, frame.tSep - 7.5 - 50);
  const u = clamp((t - 50) / total, 0, 1);
  const st = frame.stacked ? frame.stack : frame.ship;
  const R = 178 + 10 * Math.sin(u * Math.PI) - 6 * u;
  const az = 0.34 + 0.52 * u;
  const hy = -10 - 14 * Math.sin(u * Math.PI);
  const target = localToWorld(st.pos, st.quat, 0, 54, 0);
  const off = V(Math.sin(az) * R, hy, Math.cos(az) * R).applyQuaternion(st.quat);
  return { pos: target.clone().add(off), target, fov: 44 };
}

function poseStagingCine(frame, t) {
  const tSep = frame.tSep;
  const sepT = clamp(t - tSep, -7.5, 7.6);
  const sc = frame.ship.center, bc = frame.booster.center;
  const sepD = sc.distanceTo(bc);
  const mid = V().lerpVectors(bc, sc, 0.54);
  // pull back and widen progressively as the ship accelerates away so both
  // vehicles stay framed through ignition, separation and the RCS flip
  const dist = Math.max(330, 235 + 1.18 * sepD);
  const push = smoothstep(-7.5, 7.6, t - tSep);
  const pos = V(
    mid.x - 16 + 0.35 * sepT,
    mid.y + 6 + 0.42 * sepT,
    mid.z + dist - 18 * push
  );
  const target = V(mid.x + 0.16 * sepT, mid.y + 2, mid.z);
  return { pos, target, fov: 40 - 1.5 * push };
}

/* Booster boostback burn: close push-in on the flipped booster as its centre 3
 * engines relight pointing retrograde, while the ship pulls away out of frame. */
function poseBoostbackCine(frame, t) {
  const t0 = frame.tSep + 7.6;
  const t1 = frame.tSep + 24;
  const push = easeInOut(clamp((t - t0) / 11, 0, 1));
  const bc = frame.booster.center;
  // early in the shot the focus leans toward the ship so the separation reads;
  // the bias decays as the camera pushes in and the ship leaves the frame
  const bias = 0.24 * (1 - smoothstep(0, 6.5, t - t0));
  const focus = V().lerpVectors(bc, frame.ship.center, bias);
  // camera sits off to the side and slightly below the booster CoM, then
  // pushes in and drifts around it to follow the retro-burn plume
  const R = lerp(205, 130, push);
  const az = lerp(0.92, 0.58, push);
  const hy = lerp(-24, -8, push);
  const pos = V(focus.x + Math.sin(az) * R, focus.y + hy, focus.z + Math.cos(az) * R);
  return { pos, target: focus, fov: lerp(45, 41, push) };
}

function poseShipCine(frame, t) {
  const t0 = frame.tSep + 24;
  const lt = Math.max(0, t - t0);
  const sp = frame.ship;
  const pull = smoothstep(frame.tSeco - 3, frame.tSeco + 12, t);
  const R = 112 + 8 * Math.sin(lt * 0.035) + 32 * pull;
  const az = 0.66 - 0.62 * (1 - Math.exp(-lt / 55)) - 0.10 * pull;
  const el = 0.07 + 0.09 * (1 - Math.exp(-lt / 62)) + 0.022 * pull;
  const target = sp.center.clone();
  const pos = target.clone().add(V(Math.sin(az) * Math.cos(el) * R, Math.sin(el) * R, Math.cos(az) * Math.cos(el) * R));
  return { pos, target, fov: 42 + 2 * pull };
}

function poseCatchCine(frame, t) {
  const tStart = frame.tSep + 88;
  const tCatch = frame.tSep + MISSION.boosterCatchDt;
  const k = easeInOut(clamp((t - tStart) / (tCatch - tStart), 0, 1));
  const after = Math.max(0, t - tCatch);
  const R = lerp(206, 170, k) - 2.5 * Math.min(after, 24);
  const az = 0.42 - 0.05 * k + 0.004 * after;
  const hy = lerp(30, 22, k);
  const target = V(0, lerp(96, 64, k), 0);
  const pos = V(Math.sin(az) * R, hy, Math.cos(az) * R);
  return { pos, target, fov: lerp(52, 46, k) };
}

function cinematicPose(frame) {
  const shots = getCineShots(frame.tSep);
  const t = frame.t;
  let idx = shots.length - 1;
  for (let i = 0; i < shots.length; i++) if (t >= shots[i].start && t < shots[i].end) { idx = i; break; }
  const shot = shots[idx];
  const cur = shot.fn(frame, t);
  if (shot.blend > 0 && idx > 0 && t < shot.start + shot.blend) {
    const prev = shots[idx - 1];
    const prevT = clamp(t, prev.start - 1e5, prev.end - 1e-4);
    const p0 = prev.fn(frame, prevT);
    const k = easeInOut(clamp((t - shot.start) / shot.blend, 0, 1));
    return {
      pos: V().lerpVectors(p0.pos, cur.pos, k),
      target: V().lerpVectors(p0.target, cur.target, k),
      fov: lerp(p0.fov, cur.fov, k),
      shake: lerp(prev.shake ?? 0.1, shot.shake ?? 0.1, k)
    };
  }
  cur.shake = shot.shake ?? 0.1;
  return cur;
}

/* --------------------------------------------------------------------------
 *  Manual camera poses
 * ------------------------------------------------------------------------ */
function poseWide(frame, t) {
  const pos = V(94 + 4.2 * Math.sin(t * 0.05), 27 + 1.2 * Math.sin(t * 0.08), 148 + 5 * Math.sin(t * 0.04 + 1));
  const center = tracked(frame).center;
  const lifted = smoothstep(0.3, 4.2, t);
  const target = V().lerpVectors(V(0, 75, 0), center, lifted * 0.92);
  const dist = pos.distanceTo(target);
  const halfH = 78 + 12 * lifted + 0.012 * dist;
  return { pos, target, fov: clamp(2 * Math.atan(halfH / dist) * DEG, 11, 46) };
}

function poseEnginesManual(frame, t) {
  const v = frame.stacked ? frame.booster : (frame.target === 'booster' ? frame.booster : frame.ship);
  const shipView = !frame.stacked && frame.target === 'ship';
  const base = v.pos, q = v.quat;
  const off = shipView ? V(3.4, -12.5, 4.6) : V(3.5, -13.4, 4.7);
  const tgtL = shipView ? V(0, 1.4, 0) : V(0, 1.7, 0);
  return {
    pos: off.applyQuaternion(q).add(base),
    target: tgtL.applyQuaternion(q).add(base),
    fov: 50, shake: 0.8
  };
}

function poseArms(frame, t) {
  const cy = frame.armCarriageWorldY;
  return {
    pos: V(-18 + 1.8 * Math.sin(t * 0.14), cy + 8.5 + 0.8 * Math.sin(t * 0.11), 58),
    target: V(-1, cy - 1.4, 0),
    fov: 46, shake: 0.2
  };
}

function poseGround(frame, t) {
  const pos = V(60 + 1.2 * Math.sin(t * 0.07), 3.2, 152);
  const center = tracked(frame).center;
  const follow = smoothstep(0.2, 2.5, t);
  const target = V().lerpVectors(V(0, 72, 0), center, follow);
  target.y -= 6 * follow;
  const dist = pos.distanceTo(target);
  const climb = smoothstep(0, 12, t);
  const halfH = 76 + 28 * climb + 0.015 * dist;
  return { pos, target, fov: clamp(2 * Math.atan(halfH / dist) * DEG, 4, 46), shake: 0.45 };
}

function poseChase(frame, t) {
  const V3 = frame.stacked ? frame.stack : (frame.target === 'booster' ? frame.booster : frame.ship);
  let target, R, az, hy;
  if (frame.stacked) {
    R = 166; az = 0.52 + 0.03 * Math.sin(t * 0.1); hy = 10;
    target = localToWorld(V3.pos, V3.quat, 0, 56, 0);
  } else if (frame.target === 'booster') {
    R = 146; az = 0.6 + 0.04 * Math.sin(t * 0.12); hy = 2;
    target = localToWorld(V3.pos, V3.quat, 0, 33, 0);
  } else {
    R = 128; az = 0.5 + 0.05 * Math.sin(t * 0.1); hy = -12;
    target = localToWorld(V3.pos, V3.quat, 0, 23, 0);
  }
  const off = V(Math.sin(az) * R, hy, Math.cos(az) * R).applyQuaternion(V3.quat);
  return { pos: target.clone().add(off), target, fov: 42, shake: 0.15 };
}

function manualPose(frame, mode) {
  switch (mode) {
    case 'engines': return poseEnginesManual(frame, frame.t);
    case 'arms': return poseArms(frame, frame.t);
    case 'ground': return poseGround(frame, frame.t);
    case 'chase': return poseChase(frame, frame.t);
    case 'wide':
    default: return poseWide(frame, frame.t);
  }
}

/* --------------------------------------------------------------------------
 *  Director
 * ------------------------------------------------------------------------ */
export class CameraDirector {
  constructor(camera, domElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 1500;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = 1.56;
    this.controls.enabled = false;
    this.controls.enabled = false;

    this.mode = null;
    this.cinematic = null;
    this.transition = null;
    this.current = { pos: V(120, 47, 198), target: V(0, 74, 0), fov: 37 };
    this.free = false;
    this._freeLastTarget = V();
    this._initialized = false;
    this.targetName = 'ship';
  }

  setInitial(pose) {
    this._applyPose(pose);
    this.current.pos.copy(pose.pos); this.current.target.copy(pose.target); this.current.fov = pose.fov;
    this._initialized = true;
  }

  _applyPose(p, shakeAmp = 0, t = 0) {
    const cam = this.camera;
    let pos = p.pos;
    if (shakeAmp > 0.001) {
      const dist = pos.distanceTo(p.target);
      const sx = (Math.sin(t * 61.3) * 0.6 + Math.sin(t * 97.1 + 1.2) * 0.35 + Math.sin(t * 143.7) * 0.15) * shakeAmp * 0.0016 * dist;
      const sy = (Math.sin(t * 73.7 + 0.8) * 0.55 + Math.sin(t * 113.3) * 0.3 + Math.sin(t * 157.9 + 2.0) * 0.15) * shakeAmp * 0.0016 * dist;
      const dir = V().subVectors(p.target, pos).normalize();
      const right = V().crossVectors(dir, V(0, 1, 0)).normalize();
      const up = V().crossVectors(right, dir).normalize();
      pos = pos.clone().addScaledVector(right, sx).addScaledVector(up, sy);
    }
    cam.position.copy(pos);
    cam.lookAt(p.target);
    if (Math.abs(cam.fov - p.fov) > 0.001) {
      cam.fov = p.fov; cam.updateProjectionMatrix();
    }
  }

  _startTransition(dur) {
    this.transition = {
      time: 0, dur,
      fromPos: this.camera.position.clone(),
      fromTarget: this.current.target.clone(),
      fromFov: this.camera.fov
    };
  }

  _targetCenter(frame) {
    return tracked(frame).center;
  }

  update(dt, frame, simState) {
    dt = Math.min(0.05, dt);
    const cam = this.camera;
    const wantCine = simState.cinematic;
    const wantMode = simState.cameraMode;
    const targetChanged = this._initialized && this.targetName !== simState.target;
    this.targetName = simState.target;

    // ---- detect state changes (from UI / keyboard) ----
    if (!this._initialized || wantCine !== this.cinematic || (!wantCine && wantMode !== this.mode)) {
      const prevCine = this.cinematic, prevMode = this.mode;
      const goingFree = !wantCine && wantMode === 'free';

      if (this.mode === 'free' && !goingFree) {
        this.controls.enabled = false;
      }

      if (goingFree) {
        // hand the current pose over to OrbitControls
        const tc = this._targetCenter(frame);
        const wasFree = prevMode === 'free' && prevCine === false && this.mode === 'free';
        if (!wasFree) {
          this.controls.target.copy(this.current.target);
          cam.position.copy(this.current.pos);
          cam.fov = this.current.fov; cam.updateProjectionMatrix();
        }
        this.controls.enabled = true;
        this.controls.update();
        this._freeLastTarget.copy(tc);
        this.transition = null;
        this.free = true;
      } else {
        this.free = false;
        const dur = this._initialized
          ? (wantCine ? 1.6 : (prevMode === 'free' ? 1.0 : (prevCine ? 0.95 : 1.15)))
          : 0;
        if (dur > 0) this._startTransition(dur); else this.transition = null;
      }

      this.cinematic = wantCine;
      this.mode = wantMode;
      this._initialized = true;
    } else if (targetChanged && !wantCine && wantMode !== 'free') {
      // switching tracked vehicle: glide to the new framing
      this._startTransition(1.0);
    }

    // ---- free orbit mode ----
    if (this.free) {
      const tc = this._targetCenter(frame);
      const delta = V().subVectors(tc, this._freeLastTarget);
      cam.position.add(delta);
      this.controls.target.add(delta);
      this._freeLastTarget.copy(tc);
      this.controls.update();
      this.current.pos.copy(cam.position);
      this.current.target.copy(this.controls.target);
      this.current.fov = cam.fov;
      return;
    }

    // ---- desired pose ----
    let desired;
    if (this.cinematic) desired = cinematicPose(frame);
    else desired = manualPose(frame, this.mode);

    const shakeAmp = (desired.shake ?? 0.1) * (frame.shakeScale ?? 1);
    // deterministic camera shake (zero when engines are not firing near the pad)
    const camPose = { pos: desired.pos.clone(), target: desired.target.clone(), fov: desired.fov };

    if (this.transition) {
      const tr = this.transition;
      tr.time += dt;
      const k = easeInOut(clamp(tr.time / tr.dur, 0, 1));
      const pos = V().lerpVectors(tr.fromPos, camPose.pos, k);
      const tgt = V().lerpVectors(tr.fromTarget, camPose.target, k);
      const fov = lerp(tr.fromFov, camPose.fov, k);
      this._applyPose({ pos, target: tgt, fov }, 0, frame.t);
      this.current.pos.copy(pos); this.current.target.copy(tgt); this.current.fov = fov;
      if (tr.time >= tr.dur) this.transition = null;
    } else {
      this._applyPose(camPose, shakeAmp, frame.t);
      this.current.pos.copy(camPose.pos); this.current.target.copy(camPose.target); this.current.fov = camPose.fov;
    }
  }
}
