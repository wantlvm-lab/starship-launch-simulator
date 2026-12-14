import * as THREE from '../../vendor/three.module.js';
import { MISSION } from '../config.js';
import { autoArmPose, delugeIntensity, engineStatus, smoothstep as ss, lerp as lerpN, clamp as clampN } from '../sim/engines.js';
import { spaceFactor } from '../sim/trajectory.js';
import { createTextures, createMaterials } from './materials.js';
import { Environment } from './environment.js';
import { Rocket } from './rocket.js';
import { LaunchComplex } from './tower.js';
import { Flames } from './flames.js';
import { Smoke } from './smoke.js';
import { CameraDirector, getShotInfo } from './CameraDirector.js';
import { PostFX } from './postfx.js';
import { V, clamp, lerp, smoothstep } from './geometry.js';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export class Simulator {
  constructor(canvas, sim, assets = null) {
    this.canvas = canvas;
    this.sim = sim;
    this.assets = assets;
    this.realT = 0;

    /* ------------------------------ renderer ----------------------------- */
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.dprNative = Math.min(window.devicePixelRatio || 1, 2);

    this.scene = new THREE.Scene();
    this.scene.name = 'StarshipMission';
    this.scene.fog = new THREE.FogExp2(0x6f5a75, 0.000105);

    this.camera = new THREE.PerspectiveCamera(37, window.innerWidth / window.innerHeight, 0.5, 150000);
    this.camera.position.set(132, 50, 216);
    this.camera.lookAt(0, 76, 0);

    /* ----------------------------- world objects ------------------------- */
    this.tex = createTextures(renderer);
    this.mats = createMaterials(this.tex);
    this.env = new Environment(this.scene, renderer, this.mats, this.tex, assets);
    this.complex = new LaunchComplex(this.mats);
    this.scene.add(this.complex.root);
    if (!assets || !assets.models) throw new Error('Vehicle assets missing');
    this.rocket = new Rocket(this.mats, assets.models);
    this.rocket.setAnisotropy(Math.min(16, renderer.capabilities.getMaxAnisotropy()));
    this.scene.add(this.rocket.root);
    this.flames = new Flames(this.rocket, this.mats);
    this.flames._addGlowsTo(this.scene);
    this.smoke = new Smoke();
    this.scene.add(this.smoke.group);
    this.smoke.rebuild(sim.trajectory, sim.tSep, sim.tSeco);
    this._lastTSep = sim.tSep;

    // dynamic fire lights
    this.fireB = new THREE.PointLight(0xff7a2c, 0, 340, 1.85);
    this.fireS = new THREE.PointLight(0xff8a3a, 0, 300, 1.85);
    this.scene.add(this.fireB, this.fireS);
    this._firePos = new THREE.Vector3(0, 6, 0);

    /* ------------------------------- post fx ----------------------------- */
    this.pixelRatio = this.dprNative;
    renderer.setPixelRatio(this.pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    this.postfx = new PostFX(renderer, this.scene, this.camera, window.innerWidth, window.innerHeight, this.pixelRatio);

    /* ------------------------------- camera ------------------------------ */
    this.director = new CameraDirector(this.camera, canvas);

    /* ------------------------------ runtime ------------------------------ */
    this._zeroPilotB = new Uint8Array(33);
    this._zeroPilotS = new Uint8Array(6);
    this._armVis = { openL: 0, openR: 0, carriageY: 84 };
    this._tmpV = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
    this._center = new THREE.Vector2();
    this._radius = new THREE.Vector2();
    this._shots = null;

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this.setQuality(sim.quality, true);
    this.update(0.016);   // prime the scene so the first visible frame is correct
  }

  /* ------------------------------------------------------------------ */
  setQuality(q, initial = false) {
    this.sim.quality = q;
    const native = window.devicePixelRatio || 1;
    this.pixelRatio = q === 'high' ? Math.min(native, 1.5) : q === 'medium' ? Math.min(native, 1.25) : 1;
    this.postfx.setQuality(q);
    // shadows off on low tier
    const cast = q !== 'low';
    if (this.env.sunLight.castShadow !== cast) {
      this.env.sunLight.castShadow = cast;
      this.env.sunLight.shadow.needsUpdate = true;
      this.scene.traverse(o => {
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach(m => { m.needsUpdate = true; });
          else o.material.needsUpdate = true;
        }
      });
    }
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h);
    this.postfx.setSize(w, h, this.pixelRatio);
  }

  /* ------------------------------------------------------------------ */
  captureDataURL() {
    this.postfx.render();
    return this.canvas.toDataURL('image/png');
  }

  /* ------------------------------------------------------------------ */
  /**
   * Advance the whole simulation by dtReal seconds and render one frame.
   * Returns a view-state snapshot used by the HUD.
   */
  update(dtRaw) {
    const dt = Math.min(0.06, Math.max(0.001, dtRaw));
    const sim = this.sim;
    sim.advance(dt);
    this.realT += dt;
    const realT = this.realT;
    const t = sim.t, tSep = sim.tSep, tSeco = sim.tSeco;

    /* ---------------- trajectory & vehicle kinematics ---------------- */
    const tr = sim.trajectory.sample(t);
    const stacked = tr.stacked;

    // engine levels (auto timeline or manual override)
    const manual = sim.engineMode === 'manual';
    const lvB = manual ? sim.manualLevels.booster : sim.autoEngine.levels.booster;
    const lvS = manual ? sim.manualLevels.ship : sim.autoEngine.levels.ship;
    const plB = manual ? this._zeroPilotB : sim.autoEngine.pilot.booster;
    const plS = manual ? this._zeroPilotS : sim.autoEngine.pilot.ship;

    let sumB = 0, sumS = 0, cntB = 0, cntS = 0;
    for (let i = 0; i < lvB.length; i++) { sumB += lvB[i]; if (lvB[i] > 0.28) cntB++; }
    for (let i = 0; i < lvS.length; i++) { sumS += lvS[i]; if (lvS[i] > 0.28) cntS++; }
    const thrB = sumB / lvB.length, thrS = sumS / lvS.length;
    const hotStage = sim.autoEngine.hotStage;
    // manual ship ignition while still stacked is expressed through the hot-stage vent ring
    const hotVis = Math.max(hotStage, (manual && stacked) ? clamp(thrS, 0, 1) : 0);

    // visual world poses (continuous across separation; true-scale near-field staging)
    const vp = sim.trajectory.visualPose(t);
    const shipPos = V(vp.ship.x, vp.ship.y, 0), boostPos = V(vp.booster.x, vp.booster.y, 0);
    let shipRot = vp.ship.rot, boostRot = vp.booster.rot;
    const altAbovePad = Math.max(0, boostPos.y - MISSION.holdY);
    const nearPad = 1 - smoothstep(110, 820, altAbovePad);

    // mechanical shake near the pad (thrust-driven, deterministic)
    const shakeBase = clamp(thrB, 0, 1) * nearPad;
    if (stacked) {
      const sx = (Math.sin(t * 57.3) + 0.55 * Math.sin(t * 91.7 + 1.0) + 0.3 * Math.sin(t * 137.1)) * 0.042 * shakeBase;
      const sy = (Math.sin(t * 63.1 + 0.7) + 0.5 * Math.sin(t * 103.3) + 0.25 * Math.sin(t * 149.9)) * 0.036 * shakeBase;
      const sr = (Math.sin(t * 49.9 + 0.4) + 0.4 * Math.sin(t * 83.1)) * 0.0014 * shakeBase;
      shipPos.x += sx; shipPos.y += sy; boostPos.x += sx; boostPos.y += sy;
      shipRot += sr; boostRot += sr;
    } else {
      const s1 = (Math.sin(t * 44.1) + 0.5 * Math.sin(t * 77.3 + 0.6)) * 0.012 * thrS;
      const s2 = (Math.sin(t * 51.7 + 0.3) + 0.5 * Math.sin(t * 89.9)) * 0.012 * thrB;
      const uS = V(0, 1, 0).applyAxisAngle(Z_AXIS, shipRot);
      const uB = V(0, 1, 0).applyAxisAngle(Z_AXIS, boostRot);
      shipPos.addScaledVector(uS, s1);
      boostPos.addScaledVector(uB, s2);
    }

    const shipQuat = new THREE.Quaternion().setFromAxisAngle(Z_AXIS, shipRot);
    const boostQuat = new THREE.Quaternion().setFromAxisAngle(Z_AXIS, boostRot);
    const upS = V(0, 1, 0).applyQuaternion(shipQuat);
    const upB = V(0, 1, 0).applyQuaternion(boostQuat);

    const ship = {
      pos: shipPos, quat: shipQuat, up: upS,
      center: shipPos.clone().addScaledVector(upS, 26),
      top: shipPos.clone().addScaledVector(upS, 50)
    };
    const booster = {
      pos: boostPos, quat: boostQuat, up: upB,
      center: boostPos.clone().addScaledVector(upB, 35),
      top: boostPos.clone().addScaledVector(upB, 70)
    };
    const stack = stacked ? { pos: boostPos, quat: boostQuat, up: upB, center: boostPos.clone().addScaledVector(upB, 58), top: ship.top } : null;

    const catchShot = !stacked && sim.cinematic && getShotInfo(t, tSep).id === 'catch';
    let focusAlt, spaceK;
    if (stacked) {
      focusAlt = tr.ship.alt;
      spaceK = spaceFactor(Math.max(0, focusAlt));
    } else if (sim.target === 'booster') {
      focusAlt = tr.booster.alt;
      spaceK = spaceFactor(Math.max(0, focusAlt));
    } else if (catchShot) {
      // the catch shot cuts back to the pad: light the local coast at dusk
      focusAlt = tr.booster.alt;
      spaceK = spaceFactor(Math.max(0, focusAlt));
    } else {
      focusAlt = tr.ship.alt;
      spaceK = spaceFactor(Math.max(0, focusAlt));
    }

    /* -------------------------- rocket pose --------------------------- */
    this.rocket.setPose(boostPos, boostQuat, shipPos, shipQuat);

    // aero surfaces & deployables
    const finDeploy = smoothstep(tSep + 1.0, tSep + 5.0, t);
    let aftDefl, fwdDefl;
    if (stacked) {
      aftDefl = 0.024 + 0.012 * Math.sin(t * 0.7);
      fwdDefl = -0.012 + 0.009 * Math.sin(t * 0.6 + 1.0);
    } else {
      const kS = smoothstep(tSep + 2, tSep + 12, t);
      const cut = 1 - smoothstep(tSeco - 2, tSeco + 8, t);
      aftDefl = 0.03 + 0.07 * kS * cut + 0.018 * Math.sin(t * 0.5);
      fwdDefl = -(0.02 + 0.032 * kS * cut) + 0.012 * Math.sin(t * 0.55 + 0.6);
      aftDefl = lerp(aftDefl, 0.055, smoothstep(tSeco, tSeco + 10, t));
      fwdDefl = lerp(fwdDefl, -0.018, smoothstep(tSeco, tSeco + 10, t));
    }
    this.rocket.update({
      t, stacked, hotStage: hotVis, finDeploy, aftDefl, fwdDefl, realT, spaceK,
      gimbal: Math.max(thrB, stacked ? 0 : thrS, (sim.autoEngine.boostback || 0) * 0.9)
    });

    /* --------------------------- launch site -------------------------- */
    let openL, openR, carriageY;
    if (sim.armMode === 'auto') {
      const a = autoArmPose(t, tSep);
      openL = a.openL; openR = a.openR; carriageY = a.carriageY;
      this._armVis.openL = openL; this._armVis.openR = openR; this._armVis.carriageY = carriageY;
    } else {
      const m = sim.armManual;
      const tgL = m.left, tgR = m.right, tgY = 64 + 36 * m.carriage;
      const k = 1 - Math.exp(-dt * 8);
      this._armVis.openL += (tgL - this._armVis.openL) * k;
      this._armVis.openR += (tgR - this._armVis.openR) * k;
      this._armVis.carriageY += (tgY - this._armVis.carriageY) * k;
      openL = this._armVis.openL; openR = this._armVis.openR; carriageY = this._armVis.carriageY;
    }
    const deluge = delugeIntensity(t);
    const clampRelease = smoothstep(0.28, 1.05, t);
    const nearPadThrust = clamp(thrB * (1 - smoothstep(55, 360, altAbovePad)), 0, 1);
    this.complex.update({
      openL, openR, carriageY, deluge, simT: t, clampRelease,
      engineGlow: nearPadThrust * Math.min(1.3, sim.flameGain), realT
    });

    /* ----------------------------- flames ----------------------------- */
    this.flames.update({
      t, realT, levels: { booster: lvB, ship: lvS }, pilot: { booster: plB, ship: plS },
      flameGain: sim.flameGain, spaceK, stacked,
      boosterPos: boostPos, boosterQuat: boostQuat, shipPos, shipQuat,
      hotStage: hotVis, boosterThrust: thrB, shipThrust: stacked ? 0 : thrS, cameraPos: this.camera.position
    });

    /* ------------------------------ smoke ----------------------------- */
    if (this._lastTSep !== tSep) {
      this.smoke.rebuild(sim.trajectory, tSep, tSeco);
      this._lastTSep = tSep;
    }
    this._firePos.set(boostPos.x, 6, 0);
    this.smoke.update({
      simT: t, realT, density: sim.smokeDensity,
      qualityShow: this.quality === 'high' ? 1 : this.quality === 'medium' ? 0.74 : 0.42,
      fire: nearPadThrust, fireRadius: 48, firePos: this._firePos,
      warm: 1 - 0.65 * spaceK, hotStage: hotVis, flameGain: sim.flameGain
    });

    /* --------------------------- fire lights -------------------------- */
    const gain = clamp(sim.flameGain, 0, 1.5);
    this.fireB.position.copy(boostPos).addScaledVector(upB, -7);
    const camDistB = this.camera.position.distanceTo(this.fireB.position);
    const camDistS = this.camera.position.distanceTo(this.fireS.position);
    // exposure compensation: soften the inverse-square blow-out when the camera sits right under the engines
    const expoB = 0.05 + 0.95 * smoothstep(8, 85, camDistB);
    const expoS = 0.05 + 0.95 * smoothstep(8, 85, camDistS);
    this.fireB.intensity = thrB * gain * 15000 * expoB * (0.92 + 0.08 * Math.sin(realT * 37.0) * Math.sin(realT * 13.0));
    this.fireS.position.copy(shipPos).addScaledVector(upS, -6);
    this.fireS.intensity = stacked ? 0 : thrS * gain * 10000 * expoS;

    /* ------------------------------ camera ---------------------------- */
    const frame = {
      t, tSep, tSeco, stacked, target: sim.target, spaceK,
      ship, booster, stack, armCarriageWorldY: carriageY, shakeScale: nearPad
    };
    this.director.update(dt, frame, { cinematic: sim.cinematic, cameraMode: sim.cameraMode, target: sim.target });

    /* --------------------------- environment -------------------------- */
    this.env.update({ simT: t, spaceK, camera: this.camera, realT });

    /* ---------------------------- heat haze --------------------------- */
    this.camera.updateMatrixWorld();
    this._updateHeatHaze({ t, stacked, thrB, thrS, gain, boostPos, boostQuat, shipPos, shipQuat });

    /* ------------------------------- render --------------------------- */
    this.postfx.render();

    return {
      t, tSep, tSeco, stacked, focusAlt, spaceK,
      cntB, cntS, thrB, thrS, lvB, lvS, plB, plS,
      manual, hotStage: hotVis, shakeBase, nearPadThrust,
      target: sim.target, armOpenL: openL, armOpenR: openR, armCarriageY: carriageY, deluge,
      shipAlt: tr.ship.alt, shipDr: tr.ship.dr, shipV: tr.ship.v,
      boostAlt: tr.booster.alt, boostDr: tr.booster.dr, boostV: tr.booster.v,
      tr
    };
  }

  _updateHeatHaze({ t, stacked, thrB, thrS, gain, boostPos, boostQuat, shipPos, shipQuat }) {
    // project flame samples to screen space and distort around them
    const cam = this.camera;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, any = false, best = 0;

    const addFlame = (pos, quat, thrust, baseLen, visible) => {
      if (!visible || thrust < 0.02) return;
      const maxLen = Math.max(2, Math.min(baseLen, pos.y - 0.4));
      const lvl = clamp(thrust, 0, 1);
      const len = maxLen * (0.16 + 0.84 * Math.pow(lvl, 0.62));
      for (const f of [0.04, 0.38, 0.8, 1.0]) {
        const p = V(0, -len * f, 0).applyQuaternion(quat).add(pos);
        const ndc = p.clone().project(cam);
        if (ndc.z < -1 || ndc.z > 1) continue;
        if (ndc.x < -1.6 || ndc.x > 1.6 || ndc.y < -1.6 || ndc.y > 1.6) {
          // still count for coverage if partly on screen
        }
        minX = Math.min(minX, ndc.x); maxX = Math.max(maxX, ndc.x);
        minY = Math.min(minY, ndc.y); maxY = Math.max(maxY, ndc.y);
        any = true;
      }
      best = Math.max(best, thrust);
    };

    addFlame(boostPos, boostQuat, thrB, 48, true);
    addFlame(shipPos, shipQuat, thrS, 48, !stacked);

    if (!any || best < 0.02) {
      this.postfx.setHeat({ strength: 0, time: this.realT });
      return;
    }
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5;
    const rx = Math.max(0.10, (maxX - minX) * 0.5 + 0.08);
    const ry = Math.max(0.10, (maxY - minY) * 0.5 + 0.07);
    this._center.set(cx * 0.5 + 0.5, cy * 0.5 + 0.5);
    this._radius.set(rx * 0.5 + 0.03, ry * 0.5 + 0.03);
    const strength = 0.0048 * clamp(best * gain, 0, 1.2);
    this.postfx.setHeat({ center: this._center, radius: this._radius, strength, time: this.realT });
  }
}
