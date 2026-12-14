import * as THREE from '../../vendor/three.module.js';
import { MISSION } from '../config.js';
import { V, TAU, clamp, lerp, rng, smoothstep } from './geometry.js';
import { spaceFactor } from '../sim/trajectory.js';

const SMOKE_VERT = /* glsl */`
  attribute vec3 aOrigin;
  attribute vec3 aVel;
  attribute vec4 aMotion;   // birth, life, drag, buoyancy
  attribute vec4 aExtra;    // size0, size1, alphaMax, seed
  attribute vec4 aColor;    // r, g, b, swirl

  uniform float uSimT, uTime, uShow, uDensity;
  varying vec2 vUv; varying float vAlpha; varying float vSeed; varying float vK;
  varying vec3 vTint; varying vec3 vWorld;

  void main() {
    float seed = aExtra.w;
    if (seed > uShow) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float age = uSimT - aMotion.x;
    float life = aMotion.y;
    float k = age / life;
    if (age < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

    float t = age;
    float drag = aMotion.z;
    vec3 p = aOrigin + aVel * ((1.0 - exp(-drag * t)) / drag);
    p.y += aMotion.w * t * t * 0.5;

    // turbulent drift
    float sw = aColor.w;
    p.x += sw * t * 0.32 * sin(t * 0.52 + seed * 37.0 + aOrigin.z * 0.021);
    p.z += sw * t * 0.32 * cos(t * 0.45 + seed * 51.0 + aOrigin.x * 0.018);
    p.y += sw * 0.24 * t * sin(t * 0.58 + seed * 29.0);
    p.y = max(p.y, 0.5 + 0.3 * seed);

    float grow = pow(clamp(k, 0.0, 1.0), 0.55);
    float size = mix(aExtra.x, aExtra.y, grow);

    // camera-facing billboard
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float rot = seed * 6.2831 + age * 0.06 * (seed - 0.5) * 2.0;
    float cr = cos(rot), sr = sin(rot);
    vec2 q = vec2(position.x * cr - position.y * sr, position.x * sr + position.y * cr);
    vec3 wp = p + right * q.x * size + up * q.y * size;

    vec4 mv = viewMatrix * vec4(wp, 1.0);
    float camDist = -mv.z;
    float fadeIn = smoothstep(0.0, 0.035 + 0.04 * seed, k);
    float fadeOut = 1.0 - smoothstep(0.40 + 0.14 * seed, 1.0, k);
    vAlpha = aExtra.z * fadeIn * fadeOut * smoothstep(3.0, 26.0, camDist) * uDensity;

    vUv = uv; vSeed = seed; vK = k;
    vTint = vec3(aColor.x, aColor.y, aColor.z);
    vWorld = wp;
    gl_Position = projectionMatrix * mv;
  }`;

const SMOKE_FRAG = /* glsl */`
  uniform float uTime, uFire, uFireRadius, uWarm;
  uniform vec3 uFirePos;
  varying vec2 vUv; varying float vAlpha; varying float vSeed; varying float vK;
  varying vec3 vTint; varying vec3 vWorld;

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
    vec2 c = vUv * 2.0 - 1.0;
    float r = length(c);
    vec2 nuv = vUv * 2.35 + vec2(vSeed * 17.0, vSeed * 31.0);
    float n1 = fbm(nuv + vec2(uTime * 0.018, -vK * 0.85));
    float n2 = fbm(nuv * 2.35 + vec2(vSeed * 7.0 + uTime * 0.03, -vK * 1.5));
    float billow = n1 * 0.64 + n2 * 0.36;
    float mask = 1.0 - smoothstep(0.24, 0.90, r + (billow - 0.5) * 0.84);
    float density = mask * (0.42 + 0.82 * billow);
    float alpha = clamp(density * vAlpha, 0.0, 1.0);
    if (alpha < 0.003) discard;

    // volumetric-ish shading: top catches the twilight, underside stays cool/dark
    float top = smoothstep(0.08, 0.95, vUv.y + (billow - 0.5) * 0.55);
    vec3 base = vTint * mix(0.50, 1.06, top) * (0.68 + 0.40 * billow);
    base += vec3(0.20, 0.10, 0.06) * smoothstep(0.25, 1.0, vUv.y) * (0.45 + 0.55 * billow) * uWarm;

    // fire glow from the pad when engines are firing nearby
    vec3 d = vWorld - uFirePos;
    float dist2 = dot(d, d);
    float fire = uFire * exp(-dist2 / (2.0 * uFireRadius * uFireRadius)) * exp(-max(vWorld.y, 0.0) / 36.0);
    base += vec3(1.0, 0.40, 0.10) * fire * (0.20 + 0.46 * billow) * (0.55 + 0.45 * top);

    gl_FragColor = vec4(base, alpha);
  }`;

const SPARK_VERT = /* glsl */`
  attribute vec3 aOrigin; attribute vec3 aVel; attribute vec4 aMotion; attribute vec4 aExtra;
  uniform float uSimT;
  varying vec2 vUv; varying float vFade; varying float vSeed;
  void main() {
    float age = uSimT - aMotion.x;
    float k = age / aMotion.y;
    if (age < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float drag = aMotion.z;
    vec3 p = aOrigin + aVel * ((1.0 - exp(-drag * age)) / drag);
    p.y += aMotion.w * age * age * 0.5;
    float size = mix(aExtra.x, aExtra.y, k);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 wp = p + (right * position.x + up * position.y) * size;
    vUv = uv; vFade = pow(1.0 - k, 1.4) * (1.0 - smoothstep(0.0, 0.04, k)); vSeed = aExtra.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }`;
const SPARK_FRAG = /* glsl */`
  uniform float uLevel;
  varying vec2 vUv; varying float vFade; varying float vSeed;
  void main() {
    vec2 c = vUv * 2.0 - 1.0;
    float d = length(c);
    float a = smoothstep(1.0, 0.0, d);
    a = pow(a, 2.2) * vFade * uLevel;
    if (a < 0.004) discard;
    vec3 col = mix(vec3(3.2, 0.7, 0.15), vec3(4.5, 2.8, 1.0), smoothstep(0.55, 0.0, d + vSeed * 0.2));
    gl_FragColor = vec4(col, a);
  }`;

function sampleBirth(t0, t1, wMax, weightFn, rnd) {
  for (let k = 0; k < 80; k++) {
    const t = t0 + (t1 - t0) * rnd();
    if (rnd() * wMax <= weightFn(t)) return t;
  }
  return (t0 + t1) * 0.5;
}

export class Smoke {
  constructor() {
    this.count = 0;
    this.mesh = null;
    this.sparkMesh = null;
    this.group = new THREE.Group();
    this.group.name = 'Smoke';

    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.NormalBlending, side: THREE.DoubleSide,
      uniforms: {
        uSimT: { value: -30 }, uTime: { value: 0 }, uShow: { value: 1 }, uDensity: { value: 1 },
        uFire: { value: 0 }, uFireRadius: { value: 40 }, uWarm: { value: 1 },
        uFirePos: { value: new THREE.Vector3(0, 5, 0) }
      },
      vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG
    });

    this.sparkMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uSimT: { value: -30 }, uLevel: { value: 1 } },
      vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG
    });
  }

  _buildGeometry(items) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index;
    geo.setAttribute('position', plane.attributes.position);
    geo.setAttribute('uv', plane.attributes.uv);
    const n = items.length;
    const origin = new Float32Array(n * 3), vel = new Float32Array(n * 3);
    const motion = new Float32Array(n * 4), extra = new Float32Array(n * 4), color = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const p = items[i];
      origin.set(p.origin, i * 3); vel.set(p.vel, i * 3);
      motion.set([p.birth, p.life, p.drag, p.buoy], i * 4);
      extra.set([p.size0, p.size1, p.alpha, p.seed], i * 4);
      color.set([p.tint[0], p.tint[1], p.tint[2], p.swirl], i * 4);
    }
    geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origin, 3));
    geo.setAttribute('aVel', new THREE.InstancedBufferAttribute(vel, 3));
    geo.setAttribute('aMotion', new THREE.InstancedBufferAttribute(motion, 4));
    geo.setAttribute('aExtra', new THREE.InstancedBufferAttribute(extra, 4));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(color, 4));
    geo.instanceCount = n;
    return geo;
  }

  /**
   * Rebuild all deterministic particle definitions for the current mission profile.
   * Particle trajectories are evaluated analytically in the vertex shader from uSimT,
   * so scrubbing / reversing / pausing always produces identical clouds.
   */
  rebuild(trajectory, tSep, tSeco) {
    const rnd = rng(90210);
    const items = [];

    // ------------------------------------------------------------ steam
    {
      const N = 380;
      const wFn = (t) => 0.20 + Math.exp(-Math.pow((t - 0.2) / 2.8, 2)) + 0.42 * Math.exp(-Math.pow((t - 5.2) / 4.4, 2));
      for (let i = 0; i < N; i++) {
        const birth = sampleBirth(-3.0, 13.5, 1.45, wFn, rnd);
        const a = rnd() * TAU, r0 = 2.0 + rnd() * 10.5;
        const late = smoothstep(-1.0, 5.0, birth);
        const speed = 5 + rnd() * 15 + late * (5 + rnd() * 10);
        const v = 1.2 + rnd() * 6.5 + late * 2.5;
        const white = 0.60 + rnd() * 0.12;
        items.push({
          origin: [Math.cos(a) * r0, 1.2 + rnd() * (6 + late * 5), Math.sin(a) * r0],
          vel: [Math.cos(a) * speed + (rnd() - 0.5) * 5, v, Math.sin(a) * speed + (rnd() - 0.5) * 5],
          birth, life: 6.5 + rnd() * 6.8, drag: 0.48 + rnd() * 0.25, buoy: 0.9 + rnd() * 1.15,
          size0: 6.0 + rnd() * 5.0, size1: 30 + rnd() * 26, alpha: 0.24 + rnd() * 0.22,
          seed: rnd(), swirl: 2.2 + rnd() * 3.6,
          tint: [white, white + 0.015, white + 0.05]
        });
      }
    }

    // ------------------------------------------------------------ ground dust / smoke ring
    {
      const N = 210;
      const wFn = (t) => 0.15 + Math.exp(-Math.pow((t - 1.1) / 1.9, 2)) + 0.28 * Math.exp(-Math.pow((t - 3.4) / 2.2, 2));
      for (let i = 0; i < N; i++) {
        const birth = sampleBirth(0.15, 8.8, 1.25, wFn, rnd);
        const a = rnd() * TAU, r0 = 7.2 + rnd() * 6.5;
        const sp = 15 + rnd() * 26;
        const warm = 0.34 + rnd() * 0.10;
        items.push({
          origin: [Math.cos(a) * r0, 0.7 + rnd() * 1.8, Math.sin(a) * r0],
          vel: [Math.cos(a) * sp, 0.4 + rnd() * 2.8, Math.sin(a) * sp],
          birth, life: 6.2 + rnd() * 5.8, drag: 0.40 + rnd() * 0.18, buoy: 0.15 + rnd() * 0.55,
          size0: 5.5 + rnd() * 4.5, size1: 24 + rnd() * 20, alpha: 0.22 + rnd() * 0.2,
          seed: rnd(), swirl: 1.4 + rnd() * 3.2,
          tint: [warm + 0.28, warm + 0.20, warm + 0.13]
        });
      }
    }

    // ------------------------------------------------------------ deluge mist
    {
      const N = 160;
      for (let i = 0; i < N; i++) {
        const birth = -30 + rnd() * 33.6;
        const a = rnd() * TAU, r0 = 12.5 + rnd() * 7.0;
        const inward = 2.0 + rnd() * 5.0;
        items.push({
          origin: [Math.cos(a) * r0, 0.7 + rnd() * 1.2, Math.sin(a) * r0],
          vel: [-Math.cos(a) * inward + (rnd() - 0.5) * 3, 5.5 + rnd() * 8.5, -Math.sin(a) * inward + (rnd() - 0.5) * 3],
          birth, life: 2.6 + rnd() * 2.8, drag: 0.85 + rnd() * 0.3, buoy: 0.25 + rnd() * 0.5,
          size0: 1.8 + rnd() * 2.2, size1: 8 + rnd() * 9, alpha: 0.16 + rnd() * 0.2,
          seed: rnd(), swirl: 0.8 + rnd() * 1.6,
          tint: [0.52, 0.64, 0.86]
        });
      }
    }

    // ------------------------------------------------------------ LOX vent vapour during terminal count
    {
      const N = 44;
      for (let i = 0; i < N; i++) {
        const birth = -10.2 + rnd() * 7.4;
        const a = rnd() * TAU;
        const h = 2.5 + rnd() * 38;
        const r = 4.7 + rnd() * 0.35;
        items.push({
          origin: [Math.cos(a) * r, MISSION.holdY + h, Math.sin(a) * r],
          vel: [Math.cos(a) * (0.5 + rnd() * 1.2), -0.35 + rnd() * 0.7, Math.sin(a) * (0.5 + rnd() * 1.2)],
          birth, life: 2.2 + rnd() * 2.0, drag: 1.0 + rnd() * 0.4, buoy: -0.25 + rnd() * 0.2,
          size0: 1.4 + rnd() * 1.5, size1: 6 + rnd() * 6, alpha: 0.10 + rnd() * 0.12,
          seed: rnd(), swirl: 0.7 + rnd() * 1.4,
          tint: [0.55, 0.63, 0.80]
        });
      }
    }

    // ------------------------------------------------------------ ascent column (smoke left behind by the climbing rocket)
    {
      const N = 72;
      for (let i = 0; i < N; i++) {
        const birth = 2.0 + rnd() * 15.0;
        const base = trajectory.visualPose(birth).booster;
        const a = rnd() * TAU, rr = 1 + rnd() * 6;
        const warm = 0.5 + rnd() * 0.12;
        items.push({
          origin: [base.x + Math.cos(a) * rr, Math.max(1.5, base.y - 2.0 - rnd() * 6), Math.sin(a) * rr],
          vel: [Math.cos(a) * (1 + rnd() * 4), -1.5 - rnd() * 2.5, Math.sin(a) * (1 + rnd() * 4)],
          birth, life: 3.2 + rnd() * 3.2, drag: 0.7 + rnd() * 0.3, buoy: 0.25 + rnd() * 0.4,
          size0: 4.5 + rnd() * 3.5, size1: 15 + rnd() * 11, alpha: 0.16 + rnd() * 0.15,
          seed: rnd(), swirl: 1.4 + rnd() * 2.2,
          tint: [warm + 0.12, warm + 0.08, warm + 0.05]
        });
      }
    }

    // ------------------------------------------------------------ RCS cold-gas puffs during booster flip
    {
      const visCfg = trajectory.vis || {};
      const flipStart = tSep + (visCfg.flip0 ?? 3.4);
      const flipEnd = tSep + (visCfg.flip1 ?? 7.4);
      const N = 40;
      for (let i = 0; i < N; i++) {
        const birth = Math.min(MISSION.tMax, Math.max(tSep + 0.05, flipStart + 0.12 + rnd() * (flipEnd - flipStart - 0.1)));
        const vp = trajectory.visualPose(birth);
        const base = vp.booster, rot = base.rot;
        const isNose = rnd() > 0.42;
        const ly = isNose ? 64 + rnd() * 6 : 3 + rnd() * 6;      // booster-local height along its axis
        const side = isNose ? -1 : 1;                            // +rot (CCW) reaction jets
        const lx = side * (4.4 + rnd() * 0.8);
        const lz = (rnd() - 0.5) * 5.5;
        const cr = Math.cos(rot), sr = Math.sin(rot);
        const wx = base.x + lx * cr - ly * sr;
        const wy = base.y + lx * sr + ly * cr;
        const sp = 7 + rnd() * 9;
        const vxL = side * sp, vyL = (rnd() - 0.5) * 3.5, vzL = (rnd() - 0.5) * 8;
        items.push({
          origin: [wx, Math.max(2.5, wy), lz],
          vel: [vxL * cr - vyL * sr, vxL * sr + vyL * cr, vzL],
          birth, life: 0.9 + rnd() * 1.2, drag: 1.5 + rnd() * 0.6, buoy: 0,
          size0: 1.5 + rnd() * 1.1, size1: 6.5 + rnd() * 4.5, alpha: 0.19 + rnd() * 0.14,
          seed: rnd(), swirl: 0.4 + rnd() * 0.7,
          tint: [0.74, 0.80, 0.94]
        });
      }
    }

    // ------------------------------------------------------------ landing burn exhaust / catch dust
    {
      const N = 80;
      for (let i = 0; i < N; i++) {
        const birth = tSep + MISSION.boosterLandingBurnDt + 0.4 + rnd() * 13.2;
        const base = trajectory.visualPose(Math.min(birth, MISSION.tMax)).booster;
        const a = rnd() * TAU, r0 = 2.5 + rnd() * 5.5;
        const sp = 6 + rnd() * 13;
        const warm = 0.5 + rnd() * 0.1;
        items.push({
          origin: [base.x + Math.cos(a) * r0, Math.max(1.2, base.y - 3.5 - rnd() * 4), Math.sin(a) * r0],
          vel: [Math.cos(a) * sp, 1.2 + rnd() * 4.5, Math.sin(a) * sp],
          birth, life: 2.8 + rnd() * 3.2, drag: 0.6 + rnd() * 0.25, buoy: 0.4 + rnd() * 0.6,
          size0: 3.6 + rnd() * 3.2, size1: 15 + rnd() * 13, alpha: 0.13 + rnd() * 0.13,
          seed: rnd(), swirl: 1.2 + rnd() * 2.0,
          tint: [warm + 0.16, warm + 0.12, warm + 0.08]
        });
      }
    }
    {
      const N = 60;
      for (let i = 0; i < N; i++) {
        const birth = tSep + MISSION.boosterCatchDt - 1.4 + rnd() * 2.8;
        const a = rnd() * TAU, r0 = 9 + rnd() * 12;
        const sp = 7 + rnd() * 14;
        const warm = 0.36 + rnd() * 0.1;
        items.push({
          origin: [Math.cos(a) * r0, 0.8 + rnd() * 1.6, Math.sin(a) * r0],
          vel: [Math.cos(a) * sp, 0.5 + rnd() * 2.4, Math.sin(a) * sp],
          birth, life: 3.0 + rnd() * 3.0, drag: 0.5 + rnd() * 0.2, buoy: 0.2 + rnd() * 0.4,
          size0: 4.5 + rnd() * 3.5, size1: 16 + rnd() * 14, alpha: 0.14 + rnd() * 0.13,
          seed: rnd(), swirl: 1.2 + rnd() * 2.4,
          tint: [warm + 0.24, warm + 0.18, warm + 0.12]
        });
      }
    }

    const geo = this._buildGeometry(items);
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.group.add(this.mesh);
    this.count = items.length;

    /* ---------------------------- hot-stage sparks --------------------------- */
    {
      const SN = 150;
      const ringY = 70.0;
      const n = SN;
      const origin = new Float32Array(n * 3), vel = new Float32Array(n * 3), motion = new Float32Array(n * 4), extra = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const a = rnd() * TAU;
        const birth = tSep - 1.9 + rnd() * 2.9;
        const vp = trajectory.visualPose(Math.min(birth, MISSION.tMax));
        const base = vp.booster, rot = base.rot;
        const cr = Math.cos(rot), sr = Math.sin(rot);
        const r = 4.7;
        const lx = Math.cos(a) * r, lz = Math.sin(a) * r;
        // ring vent position in world space (local (lx, ringY, lz) rotated around Z)
        const px = base.x + lx * cr - ringY * sr;
        const py = base.y + lx * sr + ringY * cr + (rnd() - 0.5) * 2.2;
        const pz = lz;
        const sp = 16 + rnd() * 42;
        // radial exhaust direction in world space + a little downward along the booster axis
        const dirx = Math.cos(a) * cr;
        const diry = Math.cos(a) * sr;
        const dirz = Math.sin(a);
        const down = 4 + rnd() * 10;
        origin.set([px, py, pz], i * 3);
        vel.set([dirx * sp + sr * down, diry * sp - cr * down, dirz * sp], i * 3);
        motion.set([birth, 0.5 + rnd() * 0.95, 0.9 + rnd() * 0.6, -7.5], i * 4);
        extra.set([1.1 + rnd() * 1.1, 0.25, 0, rnd()], i * 4);
      }
      const plane = new THREE.PlaneGeometry(1, 1);
      const sg = new THREE.InstancedBufferGeometry();
      sg.index = plane.index;
      sg.setAttribute('position', plane.attributes.position);
      sg.setAttribute('uv', plane.attributes.uv);
      sg.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origin, 3));
      sg.setAttribute('aVel', new THREE.InstancedBufferAttribute(vel, 3));
      sg.setAttribute('aMotion', new THREE.InstancedBufferAttribute(motion, 4));
      sg.setAttribute('aExtra', new THREE.InstancedBufferAttribute(extra, 4));
      sg.instanceCount = n;
      if (this.sparkMesh) { this.group.remove(this.sparkMesh); this.sparkMesh.geometry.dispose(); }
      this.sparkMesh = new THREE.Mesh(sg, this.sparkMaterial);
      this.sparkMesh.frustumCulled = false;
      this.sparkMesh.renderOrder = 9;
      this.group.add(this.sparkMesh);
    }
  }

  update({ simT, realT, density, qualityShow, fire, fireRadius, firePos, warm, hotStage, flameGain }) {
    const u = this.material.uniforms;
    u.uSimT.value = simT;
    u.uTime.value = realT;
    u.uShow.value = qualityShow;
    u.uDensity.value = density * 0.95;
    u.uFire.value = fire * clamp(flameGain, 0, 1.5);
    u.uFireRadius.value = fireRadius;
    u.uWarm.value = warm;
    u.uFirePos.value.copy(firePos);
    this.sparkMaterial.uniforms.uSimT.value = simT;
    this.sparkMaterial.uniforms.uLevel.value = clamp(hotStage * (1.0 + 0.4 * flameGain), 0, 1.35);
  }
}
