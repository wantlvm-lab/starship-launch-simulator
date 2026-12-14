import * as THREE from '../../vendor/three.module.js';
import { BOOSTER_ENGINES, SHIP_ENGINES } from '../config.js';
import { V, TAU, clamp, lerp, mergeGeos, smoothstep } from './geometry.js';

/* --------------------------------------------------------------------------
 *  Layered plume mesh: outer envelope + white-hot inner core
 * ------------------------------------------------------------------------ */
function makePlumeGeometry() {
  const shell = (id) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 20, 20, true);
    g.translate(0, -0.5, 0);                  // top at y=0, tail at y=-1
    const pos = g.attributes.position;
    const n = pos.count;
    const aT = new Float32Array(n), aU = new Float32Array(n), aS = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      aT[i] = clamp(-y, 0, 1);
      aU[i] = Math.atan2(z, x) / TAU + 0.5;
      aS[i] = id;
    }
    g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    g.setAttribute('aU', new THREE.BufferAttribute(aU, 1));
    g.setAttribute('aShell', new THREE.BufferAttribute(aS, 1));
    return g;
  };
  return mergeGeos([shell(0), shell(1)]);
}

const FLAME_VERT = /* glsl */`
  attribute float aT; attribute float aU; attribute float aShell;
  uniform float uTime, uLevel, uPilot, uLength, uRadius, uGain, uExpand, uSeed;
  varying vec2 vUv; varying vec3 vWorld; varying vec3 vNormW;
  varying float vShell; varying float vT; varying float vSeed; varying float vLvl;
  void main() {
    float lvl = clamp(uLevel, 0.0, 1.0);
    bool pilotOnly = (lvl < 0.004 && uPilot > 0.01);
    if (lvl < 0.004 && uPilot <= 0.01) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = aT;
    float flick = 0.95 + 0.05 * sin(uTime * 33.0 + uSeed * 7.0 + t * 9.0) + 0.025 * sin(uTime * 19.0 + uSeed * 3.0);
    float L = uLength * uGain * (0.16 + 0.84 * pow(lvl, 0.62)) * flick;
    if (pilotOnly) L = max(1.4, uLength * 0.065 * uGain);

    float shellScale = mix(1.0, 0.46, aShell);
    float profile = mix(0.46, 1.0, smoothstep(0.0, 0.15, t)) * (1.0 - 0.36 * smoothstep(0.38, 1.0, t));
    float radius = uRadius * shellScale * profile * (1.0 + (uExpand - 1.0) * (0.25 + 0.75 * t));
    float wob = 0.055 * t * t * sin(t * 6.0 - uTime * 13.0 + uSeed * 5.0)
              + 0.024 * t * t * sin(t * 15.0 + uTime * 19.0 + uSeed * 2.0);
    float ang = aU * 6.28318;
    float ripple = 1.0 + 0.085 * sin(t * 12.0 - uTime * 24.0 + aU * 18.85 + uSeed * 3.0) * mix(0.3, 1.0, t);
    vec3 p = vec3(cos(ang) * radius * ripple + wob, -t * L * mix(1.0, 0.70, aShell), sin(ang) * radius * ripple + wob * 0.5);
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    vNormW = normalize(mat3(modelMatrix) * vec3(cos(ang), 0.22, sin(ang)));
    vUv = vec2(aU, t); vT = t; vShell = aShell; vSeed = uSeed; vLvl = pilotOnly ? 0.0 : lvl;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const FLAME_FRAG = /* glsl */`
  uniform float uTime, uGain, uPilot, uKind;
  uniform vec3 uColorCore, uColorMid, uColorEdge, uColorBlue;
  varying vec2 vUv; varying vec3 vWorld; varying vec3 vNormW;
  varying float vShell; varying float vT; varying float vSeed; varying float vLvl;

  float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.07 + vec2(5.3, 9.1); a *= 0.5; }
    return s;
  }

  void main() {
    float t = vT;
    float u = vUv.x;
    vec3 Vd = normalize(cameraPosition - vWorld);
    float facing = abs(dot(normalize(vNormW), Vd));
    facing = pow(clamp(facing, 0.0, 1.0), 1.35);

    float n1 = fbm(vec2(u * 5.0 + vSeed * 11.0, t * 7.0 - uTime * 5.2 + vSeed * 3.0));
    float n2 = fbm(vec2(u * 11.0 - vSeed * 4.0 + 2.3, t * 15.0 - uTime * 9.0));
    float n = n1 * 0.64 + n2 * 0.36;

    float core = smoothstep(0.42, 0.99, facing + (n - 0.5) * 0.36);
    vec3 col = mix(uColorEdge, uColorMid, smoothstep(0.10, 0.68, core + (n - 0.5) * 0.22));
    col = mix(col, uColorCore, smoothstep(0.55, 1.0, core) * mix(0.55, 1.0, vShell));

    // methane / LOX ignition zone near the nozzle
    float blueZone = 1.0 - smoothstep(0.0, 0.075 + 0.05 * vSeed, t + (n - 0.5) * 0.04);
    col = mix(col, uColorBlue, blueZone * 0.72);

    // Mach diamonds (sea-level plumes only)
    float diamonds = pow(0.5 + 0.5 * sin(t * 58.0 - 1.6 + vSeed * 5.0), 8.0) * (1.0 - smoothstep(0.10, 0.40, t));
    col += uColorCore * diamonds * 0.65 * core * (1.0 - vShell) * (1.0 - uKind);

    float nozzleFade = smoothstep(0.0, 0.035, t);
    float tail = 1.0 - smoothstep(0.52, 1.0, t);
    float alpha = nozzleFade * tail * mix(0.30, 0.78, vShell) * (0.42 + 0.62 * core) * (0.70 + 0.50 * n);
    alpha *= mix(0.55 + 0.45 * core, 1.0, vShell);
    // soften the silhouette so plumes read as volumetric fire rather than hard cones
    alpha *= mix(smoothstep(0.015, 0.52, facing), smoothstep(0.0, 0.36, facing), vShell);

    float pilot = step(vLvl, 0.001) * step(0.5, uPilot);
    float intensity = uGain * mix(1.45, 2.85, vShell) * mix(0.62, 1.0, vLvl);
    vec3 outc = col * intensity;
    outc = mix(outc, uColorBlue * 2.2, pilot);
    alpha *= mix(1.65, 1.0, vShell) * 1.16;
    alpha *= mix(1.0, 0.85, pilot);
    alpha = clamp(alpha, 0.0, 1.0) * smoothstep(0.0, 0.06, uGain);
    if (alpha < 0.004) discard;
    // premultiplied output for (ONE, ONE_MINUS_SRC_ALPHA) blending:
    // near plumes occlude far ones, keeping the fire saturated instead of washing to white
    gl_FragColor = vec4(outc * alpha, alpha);
  }`;

function makeFlameMaterial(core, mid, edge, blue, kind = 0, seed = 0) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 }, uLevel: { value: 0 }, uPilot: { value: 0 },
      uLength: { value: 40 }, uRadius: { value: 0.56 }, uGain: { value: 1 },
      uExpand: { value: 1 }, uKind: { value: kind }, uSeed: { value: seed },
      uColorCore: { value: new THREE.Color(core) },
      uColorMid: { value: new THREE.Color(mid) },
      uColorEdge: { value: new THREE.Color(edge) },
      uColorBlue: { value: new THREE.Color(blue) }
    },
    vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG
  });
}

function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,.9)');
  gr.addColorStop(0.16, 'rgba(255,255,255,.5)');
  gr.addColorStop(0.42, 'rgba(255,255,255,.14)');
  gr.addColorStop(0.72, 'rgba(255,255,255,.03)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

/* --------------------------------------------------------------------------
 *  Flames — 33 booster plumes + 6 ship plumes + hot-stage vent jets + glows
 * ------------------------------------------------------------------------ */
export class Flames {
  constructor(rocket, mats) {
    this.rocket = rocket;
    this.geometry = makePlumeGeometry();
    this.items = { booster: [], ship: [] };
    this.hotJets = [];
    this._tmpQ = new THREE.Quaternion();
    this._tmpV = new THREE.Vector3();
    this._down = new THREE.Vector3(0, -1, 0);

    // booster plumes
    for (let i = 0; i < rocket.boosterEngines.length; i++) {
      const e = rocket.boosterEngines[i];
      const mat = makeFlameMaterial('#ffe8b4', '#ff8a26', '#ff3408', '#5c7dff', 0, (i * 0.6180339) % 1);
      const mesh = new THREE.Mesh(this.geometry, mat);
      mesh.position.y = 0.07;
      mesh.renderOrder = 8;
      mesh.frustumCulled = false;
      e.group.add(mesh);
      this.items.booster.push({
        mesh, mat, def: e.def,
        baseLen: 48, baseRadius: e.def.exitRadius * 1.08, baseSeed: mat.uniforms.uSeed.value
      });
    }

    // ship plumes
    for (let i = 0; i < rocket.shipEngines.length; i++) {
      const e = rocket.shipEngines[i];
      const vac = e.def.kind === 'RVac';
      const mat = makeFlameMaterial('#fff0cc', '#ff9a3c', '#ff5a1e', '#6f92ff', vac ? 1 : 0, (i * 0.754877 + 0.31) % 1);
      const mesh = new THREE.Mesh(this.geometry, mat);
      mesh.position.y = 0.07;
      mesh.renderOrder = 8;
      mesh.frustumCulled = false;
      e.group.add(mesh);
      this.items.ship.push({
        mesh, mat, def: e.def,
        baseLen: vac ? 58 : 38, baseRadius: e.def.exitRadius * (vac ? 1.2 : 1.12), baseSeed: mat.uniforms.uSeed.value
      });
    }

    // hot-stage vent jets around the interstage ring (radial, slightly down)
    {
      const N = 14;
      const matColors = ['#ffe8b4', '#ff8a26', '#ff3c0c', '#7a7cff'];
      for (let i = 0; i < N; i++) {
        const a = i / N * TAU + 0.1;
        const mat = makeFlameMaterial(matColors[0], matColors[1], matColors[2], matColors[3], 1, (i * 0.4142 + 0.17) % 1);
        mat.uniforms.uLength.value = 17 + (i % 3) * 3.5;
        mat.uniforms.uRadius.value = 0.44;
        mat.uniforms.uExpand.value = 1.9;
        const mesh = new THREE.Mesh(this.geometry, mat);
        mesh.position.set(Math.cos(a) * 4.66, 69.9, Math.sin(a) * 4.66);
        const dir = V(Math.cos(a), -0.34 - (i % 2) * 0.12, Math.sin(a)).normalize();
        mesh.quaternion.setFromUnitVectors(this._down, dir);
        mesh.renderOrder = 8; mesh.frustumCulled = false;
        rocket.booster.add(mesh);
        this.hotJets.push({ mesh, mat, seed: mat.uniforms.uSeed.value, len: 17 + (i % 3) * 3.5 });
      }
    }

    // additive glow sprites (booster cluster + ship cluster)
    const glowTex = makeGlowTexture();
    const mkGlow = (color, scale) => {
      const m = new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false });
      const s = new THREE.Sprite(m);
      s.scale.setScalar(scale); s.renderOrder = 9; s.frustumCulled = false;
      rocket.root.parent ? rocket.root.parent.add(s) : null;
      return s;
    };
    this.glowBooster = mkGlow(0xff7b2e, 30);
    this.glowShip = mkGlow(0xffa04a, 26);

    this.engineCenter = V();
    this.air = V();
  }

  _addGlowsTo(scene) {
    scene.add(this.glowBooster, this.glowShip);
  }

  /**
   * Update all flame uniforms.
   * opts: { t, realT, auto/actual levels {booster, ship}, pilot {booster, ship}, flameGain, spaceK,
   *         stacked, boosterPos, boosterQuat, shipPos, shipQuat, hotStage }
   */
  update(opts) {
    const { t, realT, levels, pilot, flameGain, spaceK, stacked, boosterPos, boosterQuat, shipPos, shipQuat, hotStage } = opts;
    this.air = opts.air || this.air;

    // ---- booster main engines ----
    const maxBoosterLen = Math.max(1.5, boosterPos.y - 0.5); // keep plume above the ground while on the pad
    const expandB = 1 + (0.25 + 0.7 * spaceK) * (stacked ? 0.4 : 1.0);
    for (let i = 0; i < this.items.booster.length; i++) {
      const it = this.items.booster[i];
      const u = it.mat.uniforms;
      const lvl = levels.booster[i];
      const pl = pilot.booster[i];
      u.uTime.value = realT;
      u.uLevel.value = lvl;
      u.uPilot.value = pl;
      u.uGain.value = flameGain;
      u.uExpand.value = expandB;
      const base = it.baseLen * (1 + 0.22 * spaceK);
      const minFactor = 0.16 + 0.84 * Math.pow(clamp(lvl, 0, 1), 0.62);
      // clamp so the plume never pokes through the pad while still near the ground
      const effective = Math.min(base, maxBoosterLen / Math.max(minFactor, 0.16) * 0.97);
      u.uLength.value = effective;
      u.uRadius.value = it.baseRadius * (0.82 + 0.18 * lvl);
      it.mesh.visible = flameGain > 0.008 && (lvl > 0.004 || pl > 0.01);
    }

    // ---- ship engines ----
    const shipMax = stacked ? 0 : Math.max(1.5, shipPos.y - 0.4);
    const expandS = 1 + 0.55 * spaceK;
    for (let i = 0; i < this.items.ship.length; i++) {
      const it = this.items.ship[i];
      const u = it.mat.uniforms;
      const lvl = stacked ? 0 : levels.ship[i];
      const pl = stacked ? 0 : pilot.ship[i];
      u.uTime.value = realT;
      u.uLevel.value = lvl;
      u.uPilot.value = pl;
      u.uGain.value = flameGain;
      u.uExpand.value = expandS;
      const base = it.baseLen * (1 + 0.22 * spaceK);
      const minFactor = 0.16 + 0.84 * Math.pow(clamp(lvl, 0, 1), 0.62);
      u.uLength.value = stacked ? 0 : Math.min(base, shipMax / Math.max(minFactor, 0.16) * 0.97);
      u.uRadius.value = it.baseRadius * (0.82 + 0.18 * lvl);
      it.mesh.visible = !stacked && flameGain > 0.008 && (lvl > 0.004 || pl > 0.01);
    }

    // ---- hot-stage vent jets ----
    for (const j of this.hotJets) {
      const u = j.mat.uniforms;
      u.uTime.value = realT;
      u.uLevel.value = hotStage;
      u.uPilot.value = 0;
      u.uGain.value = flameGain;
      u.uExpand.value = 1.6;
      u.uLength.value = j.len;
      j.mesh.visible = hotStage > 0.01 && flameGain > 0.008;
    }

    // ---- additive glows ----
    // booster cluster center: slightly below engine exit plane along the booster axis
    this._tmpQ.copy(boosterQuat);
    this._tmpV.set(0, -8, 0).applyQuaternion(this._tmpQ);
    this.glowBooster.position.copy(boosterPos).add(this._tmpV);
    const bThr = opts.boosterThrust;
    const camPos = opts.cameraPos;
    const nearB = camPos ? smoothstep(16, 70, camPos.distanceTo(this.glowBooster.position)) : 1;
    const nearS = camPos ? smoothstep(16, 70, camPos.distanceTo(this.glowShip.position)) : 1;
    this.glowBooster.scale.setScalar(lerp(9, 24, smoothstep(0, 0.8, bThr)) * (0.85 + 0.15 * Math.sin(realT * 23) * Math.sin(realT * 11)));
    this.glowBooster.material.opacity = clamp(bThr * 0.2 * Math.min(1.3, flameGain), 0, 0.38) * nearB;

    this._tmpV.set(0, -6, 0).applyQuaternion(shipQuat);
    this.glowShip.position.copy(shipPos).add(this._tmpV);
    const sThr = opts.shipThrust;
    this.glowShip.scale.setScalar(lerp(10, 30, smoothstep(0, 0.8, sThr)));
    this.glowShip.material.opacity = stacked ? 0 : clamp(sThr * 0.26 * Math.min(1.3, flameGain), 0, 0.42) * nearS;
  }
}
