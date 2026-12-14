import * as THREE from '../../vendor/three.module.js';
import { BOOSTER_ENGINES, SHIP_ENGINES } from '../config.js';
import { clamp, lerp } from './geometry.js';

/**
 * High-fidelity Starship + Super Heavy built from the reusable GLB assets in
 * vendor/models (uchusen-rockets: Starship Block 3 + Superheavy V3, CC BY 4.0).
 *
 * The visible meshes come from the GLB models; this class adds:
 *  - world-space pose (booster / ship groups)
 *  - lightweight FX anchor nodes at the real engine exit plane for the 33 + 6 flame shaders
 *  - hot-stage vent glow ring
 *  - subtle gimbal motion and environment / space material response
 */
export class Rocket {
  constructor(mats, models) {
    this.mats = mats;
    this.root = new THREE.Group();
    this.root.name = 'RocketRoot';

    this.booster = new THREE.Group(); this.booster.name = 'SuperHeavy';
    this.ship = new THREE.Group(); this.ship.name = 'Starship';
    this.root.add(this.booster, this.ship);

    this.boosterModel = models.booster;
    this.shipModel = models.ship;

    // The raw ship GLB has its heat-shield facing +Z; rotate 180° so the stainless
    // steel + raceway side faces the hero camera (tiles remain visible in orbit views).
    this.shipModel.rotation.y = Math.PI;
    this.shipModel.position.set(0, 0.02, 0);

    this.booster.add(this.boosterModel);
    this.ship.add(this.shipModel);

    /* ---- articulated GLB nodes (flaps / grid fins / centre 3 nozzles) ---- */
    this.shipParts = {};
    this.boosterParts = {};
    const grab = (model, names, out) => model.traverse(o => {
      if (names.includes(o.name)) out[o.name] = o;
    });
    grab(this.shipModel, ['flap-fwd-r', 'flap-fwd-l', 'flap-aft-r', 'flap-aft-l'], this.shipParts);
    grab(this.boosterModel, ['fin-px', 'fin-nx', 'fin-py', 'fin-ny', 'nozzle-c0', 'nozzle-c1', 'nozzle-c2'], this.boosterParts);

    this.materials = {};
    this.textures = [];
    this._collectMaterials();
    this.setAnisotropy(8);

    /* ---- FX anchors at the 33 + 6 engine exit planes (bells belong to the GLB) ---- */
    this.boosterEngines = BOOSTER_ENGINES.map(def => {
      const g = new THREE.Group();
      g.position.set(def.x, 0.06, def.z);
      g.name = `fx-${def.name}`;
      this.booster.add(g);
      return { def, group: g };
    });
    this.shipEngines = SHIP_ENGINES.map(def => {
      const g = new THREE.Group();
      // shipModel is rotated by π around Y: mirror the layout to stay inside the real bells
      g.position.set(-def.x, 0.08, -def.z);
      g.name = `fx-${def.name}`;
      this.ship.add(g);
      return { def, group: g };
    });

    /* ---- hot-stage glow ring (lit only during hot-staging / manual ship ignition) ---- */
    this.hotGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff7a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false
    });
    this.hotRing = new THREE.Mesh(new THREE.TorusGeometry(4.59, 0.17, 8, 72), this.hotGlowMat);
    this.hotRing.rotation.x = Math.PI / 2;
    this.hotRing.position.y = 70.05;
    this.booster.add(this.hotRing);
    this.hotRing2 = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.28, 8, 72), this.hotGlowMat);
    this.hotRing2.rotation.x = Math.PI / 2;
    this.hotRing2.position.y = 70.05;
    this.hotRing2.scale.set(1, 1, 0.35);
    this.booster.add(this.hotRing2);

    this._hotBaseColor = new THREE.Color(0xff7a2a);
    this._hotLerpColor = new THREE.Color(0xffd9a0);
    this._spaceSteelColor = new THREE.Color(0xf2f4f7);
  }

  _collectMaterials() {
    const seen = new Set();
    const visit = (model) => {
      model.traverse(o => {
        if (!o.isMesh) return;
        const m = o.material;
        if (!m) return;
        const nm = m.name || '';
        const tiny = (nm === 'bell' || nm === 'engine-metal' || nm === 'engine-pale');
        o.castShadow = !tiny;
        o.receiveShadow = false;
        if (seen.has(m)) return;
        seen.add(m);
        (this.materials[nm] || (this.materials[nm] = [])).push(m);
        for (const k of ['map', 'roughnessMap', 'metalnessMap', 'normalMap', 'emissiveMap']) {
          if (m[k]) this.textures.push(m[k]);
        }
        m.envMapIntensity = 1.0;
      });
    };
    visit(this.boosterModel);
    visit(this.shipModel);

    // cache baseline PBR values for altitude / space tuning
    this._base = new Map();
    for (const name in this.materials) {
      for (const m of this.materials[name]) {
        this._base.set(m, {
          metalness: m.metalness,
          roughness: m.roughness,
          envMapIntensity: m.envMapIntensity,
          color: m.color.clone()
        });
      }
    }
  }

  setAnisotropy(aniso) {
    for (const t of this.textures) t.anisotropy = aniso;
  }

  /* ------------------------------ pose -------------------------------- */
  setPose(boosterPos, boosterQuat, shipPos, shipQuat) {
    this.booster.position.copy(boosterPos);
    this.booster.quaternion.copy(boosterQuat);
    this.ship.position.copy(shipPos);
    this.ship.quaternion.copy(shipQuat);
  }

  /**
   * Per-frame mechanical + material response.
   * st: { t, stacked, hotStage, hotVis, finDeploy, aftDefl, fwdDefl, realT, gimbal, spaceK }
   */
  update(st) {
    const { t, hotStage, realT, spaceK = 0 } = st;
    const gim = st.gimbal ?? 0;

    // ---- articulated GLB parts ----
    // grid fins: stowed flat against the body until deployment after staging
    const finDeploy = clamp(st.finDeploy ?? 0, 0, 1);
    const stow = (1 - finDeploy) * 1.02;
    const bp = this.boosterParts;
    if (bp['fin-px']) bp['fin-px'].rotation.z = stow;
    if (bp['fin-nx']) bp['fin-nx'].rotation.z = -stow;
    if (bp['fin-py']) bp['fin-py'].rotation.x = stow;
    if (bp['fin-ny']) bp['fin-ny'].rotation.x = -stow;

    // ship flaps: deflect around the hinge line along the body axis
    const af = st.aftDefl ?? 0, ff = st.fwdDefl ?? 0;
    const sp = this.shipParts;
    if (sp['flap-aft-r']) sp['flap-aft-r'].rotation.y = af;
    if (sp['flap-aft-l']) sp['flap-aft-l'].rotation.y = -af;
    if (sp['flap-fwd-r']) sp['flap-fwd-r'].rotation.y = ff;
    if (sp['flap-fwd-l']) sp['flap-fwd-l'].rotation.y = -ff;

    // centre 3 Raptor nozzles follow the engine gimbal (same phase as FX anchors)
    for (let i = 0; i < 3; i++) {
      const node = bp[`nozzle-c${i}`];
      if (!node) continue;
      const a = t * 0.9 + i * 2.1;
      node.rotation.x = Math.sin(a) * 0.028 * gim;
      node.rotation.z = Math.cos(a * 0.83 + 1.2) * 0.028 * gim;
    }

    // ---- hot-stage glow ring ----
    const pulse = 0.82 + 0.18 * Math.sin(realT * 42) * Math.sin(realT * 17);
    const glow = clamp(hotStage, 0, 1) * pulse;
    this.hotGlowMat.opacity = glow * 0.5;
    this.hotGlowMat.color.copy(this._hotBaseColor).lerp(this._hotLerpColor, glow * 0.35);
    this.hotRing.visible = glow > 0.012;
    this.hotRing2.visible = glow > 0.012;
    if (this.hotRing.visible) this.hotRing.rotation.z = realT * 0.6;

    // centre 3 booster engines gimbal slightly (flames follow; bells are merged in GLB)
    for (const e of this.boosterEngines) {
      if (!e.def.isCenter) continue;
      const i = e.def.idx;
      const a = t * 0.9 + i * 2.1;
      e.group.rotation.x = Math.sin(a) * 0.022 * gim;
      e.group.rotation.z = Math.cos(a * 0.83 + 1.2) * 0.022 * gim;
    }
    for (const e of this.shipEngines) {
      if (e.def.kind !== 'SL') continue;
      const i = e.def.idx;
      const a = t * 1.1 + i * 2.0;
      e.group.rotation.x = Math.sin(a) * 0.02 * gim;
      e.group.rotation.z = Math.cos(a * 0.9 + 0.5) * 0.02 * gim;
    }

    // ---- PBR response: bright dusk reflections on the pad, readable steel in orbit ----
    const steel = this.materials.steel || [];
    for (const m of steel) {
      const b = this._base.get(m);
      m.metalness = lerp(b.metalness * 0.82, 0.52, spaceK);
      m.envMapIntensity = lerp(1.12, 1.0, spaceK);
      m.color.copy(b.color).lerp(this._spaceSteelColor, spaceK * 0.45);
    }
    const tile = this.materials.tile || [];
    for (const m of tile) {
      m.envMapIntensity = lerp(0.55, 0.35, spaceK);
    }
    for (const name of ['tile-plain', 'soot', 'dark', 'bell', 'engine-metal', 'engine-pale', 'fin', 'fin-dark']) {
      const arr = this.materials[name] || [];
      for (const m of arr) m.envMapIntensity = lerp(0.9, 0.7, spaceK);
    }
  }
}
