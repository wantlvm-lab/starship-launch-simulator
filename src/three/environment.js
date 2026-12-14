import * as THREE from '../../vendor/three.module.js';
import { V, TAU, group, mesh, xform, mergeGeos, lerp, smoothstep, rng } from './geometry.js';

/* --------------------------------------------------------------------------
 *  Sky shader (dusk → space, stars, sun, high cirrus)
 * ------------------------------------------------------------------------ */
const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const SKY_FRAG = /* glsl */`
  uniform float uTime;
  uniform float uSpace;
  uniform vec3 uSunDir;
  uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uLow; uniform vec3 uHorizon;
  uniform vec3 uSunColor; uniform vec3 uCloudDark; uniform vec3 uCloudLit;
  varying vec3 vDir;

  float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float hash31(vec3 p) { p = fract(p * vec3(123.34, 345.45, 237.17)); p += dot(p, p.yzx + 34.345); return fract((p.x + p.y) * p.z); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(13.7, 7.1); a *= 0.5; }
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float sd = max(dot(d, uSunDir), 0.0);

    // ---- twilight gradient ----
    vec3 dusk = mix(uHorizon, uLow, smoothstep(-0.015, 0.10, h));
    dusk = mix(dusk, uMid, smoothstep(0.05, 0.30, h));
    dusk = mix(dusk, uZenith, smoothstep(0.22, 0.78, h));

    // warm sunset glow around the sun
    float glow = pow(sd, 5.0) * 0.26 + pow(sd, 36.0) * 0.5;
    dusk += uSunColor * glow * (1.0 - 0.55 * smoothstep(0.0, 0.35, h));
    // sun disc
    float disc = smoothstep(0.99965, 0.99984, sd);
    dusk += vec3(1.0, 0.56, 0.25) * disc * 1.25;

    // ---- high cirrus streaks ----
    if (h > -0.02) {
      vec2 cuv = d.xz / (max(h, 0.0) + 0.16);
      float n = fbm(cuv * vec2(0.55, 1.35) + vec2(uTime * 0.0035, 0.0));
      float n2 = fbm(cuv * vec2(1.6, 3.2) + vec2(4.0 + uTime * 0.004, 1.7));
      float streak = smoothstep(0.50, 0.83, n * 0.72 + n2 * 0.38);
      float band = smoothstep(0.015, 0.08, h) * (1.0 - smoothstep(0.20, 0.48, h));
      float cloud = streak * band * (1.0 - uSpace);
      vec3 ccol = mix(uCloudDark, uCloudLit, clamp(pow(sd, 1.6) * 0.9 + 0.25, 0.0, 1.0));
      ccol += uSunColor * pow(sd, 12.0) * 0.45;
      dusk = mix(dusk, ccol, cloud * 0.78);
    }

    // ---- transition to space ----
    vec3 space = mix(vec3(0.0045, 0.009, 0.024), vec3(0.0012, 0.003, 0.010), smoothstep(0.0, 0.8, h));
    // faint deep-space galactic haze
    float mw = fbm(d.xz * 2.6 + vec2(d.y * 1.8, 4.0));
    space += vec3(0.010, 0.016, 0.032) * smoothstep(0.35, 0.85, mw) * smoothstep(0.0, 0.5, h);
    space += vec3(0.028, 0.070, 0.160) * exp(-abs(h) * 11.0);     // thin blue atmospheric limb
    dusk = mix(dusk, space, uSpace);

    // ---- stars (3D cell hash so there is no projection stretching) ----
    if (uSpace > 0.01 && h > -0.06) {
      vec3 sp = d * 175.0;
      vec3 cell = floor(sp);
      vec3 f = fract(sp) - 0.5;
      float rnd = hash31(cell);
      vec3 off = vec3(hash31(cell + vec3(3.1, 7.7, 1.3)), hash31(cell + vec3(8.2, 2.4, 9.1)), hash31(cell + vec3(4.6, 6.3, 5.2))) - 0.5;
      float star = step(0.9915, rnd) * smoothstep(0.30, 0.02, length(f - off * 0.58));
      float tw = 0.62 + 0.38 * sin(uTime * (1.1 + rnd * 3.0) + rnd * 90.0);
      vec3 starCol = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.70), hash31(cell + vec3(11.0)));
      float bri = 0.75 + 2.3 * pow(hash31(cell + vec3(5.3)), 2.5);
      dusk += starCol * star * tw * bri * uSpace * smoothstep(-0.06, 0.12, h);
    }

    // below horizon (usually covered by terrain / ocean)
    if (h < 0.0) {
      vec3 below = mix(vec3(0.035, 0.03, 0.055), vec3(0.0, 0.001, 0.004), uSpace);
      dusk = mix(dusk, below, smoothstep(0.0, -0.18, h));
    }
    gl_FragColor = vec4(dusk, 1.0);
  }`;

/* --------------------------------------------------------------------------
 *  Ocean shader
 * ------------------------------------------------------------------------ */
const OCEAN_VERT = /* glsl */`
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

/* Stable, anti-aliased filmic ocean built on pre-filtered, mipmapped maps.
 *  - Every wave / detail signal comes from seamless textures sampled with hardware
 *    mip-mapping + anisotropic filtering, so minified waves dissolve smoothly instead
 *    of aliasing / boiling while the camera moves (the previous procedural per-pixel
 *    noise + finite-difference normals were the flicker source).
 *  - Layers scroll slowly on simulation time; specular lobe broadens with distance
 *    and the far field is flattened further to keep the horizon perfectly calm.        */
const OCEAN_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uNormal; uniform sampler2D uDetail; uniform sampler2D uFoam;
  uniform float uTime; uniform float uOpacity; uniform float uSpace;
  uniform vec3 uSunDir; uniform vec3 uSunColor;
  uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uHorizon; uniform vec3 uZenith;
  uniform vec3 uFogColor; uniform float uFogDensity;
  varying vec3 vWorldPos;

  vec2 rot2(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    float camH = max(cameraPosition.y, 0.0);
    vec3 V = toCam / max(dist, 0.001);

    // --- dual-scale normal layers + fine ripple layer (pre-filtered, seamless) ---
    vec2 uvA = p / 230.0 + uTime * vec2(0.0040, 0.0010);
    vec2 uvB = rot2(p, 0.62) / 660.0 + uTime * vec2(-0.0015, 0.0022);
    vec2 uvC = rot2(p, -1.1) / 46.0 + uTime * vec2(0.0080, -0.0052);
    vec3 nA = texture2D(uNormal, uvA).xyz * 2.0 - 1.0;
    vec3 nB = texture2D(uNormal, uvB).xyz * 2.0 - 1.0;
    vec3 nC = texture2D(uNormal, uvC).xyz * 2.0 - 1.0;

    float nearK = 1.0 - smoothstep(160.0, 1300.0, dist);
    float farK = smoothstep(220.0, 2400.0, dist);
    float grazing = clamp(camH / max(dist, 1.0), 0.0, 1.0);
    vec2 slope = nA.xy * 0.58 + nB.xy * 0.52 + nC.xy * (0.22 * nearK);
    slope *= mix(0.30, 1.0, grazing) * mix(1.0, 0.30, farK);

    // sharp normal for the sun glint, and a distance-flattened normal for the
    // sky reflection / fresnel so the far sea stays glassy and calm
    vec3 N = normalize(vec3(slope.x * 0.55, 1.0, slope.y * 0.55));
    vec3 Nv = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(140.0, 900.0, dist)));
    float ndv = max(dot(Nv, V), 0.0);
    float fres = 0.018 + 0.982 * pow(1.0 - ndv, 5.0);

    // --- detail / swell pattern (also mip filtered) ---
    vec3 det = texture2D(uDetail, p / 470.0 + uTime * vec2(0.0011, -0.0006)).rgb;
    vec3 det2 = texture2D(uDetail, rot2(p, 0.5) / 185.0 + uTime * vec2(-0.0019, 0.0014)).rgb;
    // --- foam mask maps (seamless, mipmapped; R patches, G streaks, B bubbles) ---
    vec3 foamA = texture2D(uFoam, p / 120.0 + uTime * vec2(0.0022, -0.0014)).rgb;
    vec3 foamB = texture2D(uFoam, rot2(p, 0.7) / 47.0 + uTime * vec2(-0.0036, 0.0028)).rgb;

    vec3 R = reflect(-V, Nv);
    float ry = clamp(R.y, 0.0, 1.0);
    vec3 skyRef = mix(uHorizon * 0.68, vec3(0.33, 0.28, 0.54), smoothstep(0.0, 0.10, ry));
    skyRef = mix(skyRef, vec3(0.075, 0.125, 0.29), smoothstep(0.08, 0.48, ry));

    float patchy = det.r * 0.55 + det2.g * 0.20 + det.b * 0.25;
    vec3 water = mix(uDeep, uShallow, clamp(0.20 + patchy * 0.30 + slope.x * 0.05, 0.0, 1.0));

    // whitecaps: sparse crests broken up by the foam maps, calmer in the distance
    float crest = det.g * 0.62 + det2.g * 0.38;
    float capField = crest * (0.55 + 0.55 * foamA.r) + foamA.r * 0.14 + foamB.g * 0.10;
    float whitecap = smoothstep(0.50, 0.92, capField) * mix(1.0, 0.22, farK);
    water = mix(water, uShallow * 1.65 + vec3(0.02, 0.05, 0.06), crest * 0.28);

    vec3 col = mix(water, skyRef, clamp(fres * 0.86, 0.0, 0.94));

    // shoreline surf: a breaking foam band along the starbase beach
    // (coast line matches the land mesh formula in _buildLand)
    float coastLine = -390.0 - 0.04 * p.x + 85.0 * sin(p.x * 0.00055) + 38.0 * sin(p.x * 0.0019 + 1.3);
    float dShore = coastLine - p.y;                       // > 0 on the sea side
    float shoreBand = smoothstep(-3.0, 4.0, dShore) * (1.0 - smoothstep(16.0, 110.0, dShore));
    float wash = 0.5 + 0.5 * sin(dShore * 0.10 - uTime * 0.75 + (foamA.g - 0.5) * 3.2 + (foamB.b - 0.5) * 1.8);
    float surf = shoreBand * smoothstep(0.30, 0.85, wash * (0.55 + 0.65 * foamA.r) + foamB.b * 0.22);
    float foamOut = clamp(whitecap * 0.42 + surf * 0.80, 0.0, 1.0);
    vec3 foamCol = mix(vec3(0.58, 0.64, 0.74), vec3(0.86, 0.89, 0.94), foamB.b * 0.45 + 0.35);
    col = mix(col, foamCol, foamOut * 0.82 * nearK + whitecap * 0.10 * (1.0 - nearK));

    // --- calm sun reflection: broad, distance-adaptive lobe, no per-pixel sparkle ---
    vec3 Hs = normalize(V + uSunDir);
    float ndh = max(dot(N, Hs), 0.0);
    float rough = smoothstep(35.0, 360.0, camH + dist * 0.16);
    float sharp = mix(56.0, 8.0, rough);
    float spec = pow(ndh, sharp) * mix(0.95, 0.34, rough) + pow(ndh, 6.0) * 0.10;
    spec *= 1.0 - 0.35 * farK;
    col += uSunColor * spec * 0.55;

    // brief high-altitude darkening while handing over to the Earth globe
    col = mix(col, col * vec3(0.32, 0.44, 0.62), uSpace * 0.7);

    float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
    gl_FragColor = vec4(col, uOpacity);
  }`;

/* --------------------------------------------------------------------------
 *  Earth globe (NASA Blue Marble day / night lights / clouds / ocean mask)
 * ------------------------------------------------------------------------ */
const EARTH_VERT = /* glsl */`
  varying vec2 vUv; varying vec3 vWorldPos; varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const EARTH_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uDay; uniform sampler2D uNight; uniform sampler2D uClouds; uniform sampler2D uSpec;
  uniform vec3 uSunDir; uniform vec3 uCenter;
  uniform float uTime;
  varying vec2 vUv; varying vec3 vWorldPos; varying vec3 vWorldNormal;

  float h31(vec3 p) { p = fract(p * vec3(127.1, 311.7, 74.7)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
  float vn3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y);
    float b = mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y);
    return mix(a, b, f.z);
  }
  float fbm3(vec3 p) {
    float s = 0.0, a = 0.55;
    for (int i = 0; i < 3; i++) { s += a * vn3(p); p = p * 2.07 + vec3(11.3, 5.7, 8.1); a *= 0.5; }
    return s;
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndl = dot(N, uSunDir);
    float dayK = smoothstep(-0.22, 0.14, ndl);
    float lit = smoothstep(-0.10, 0.55, ndl);

    // seamless procedural micro-detail (keeps the surface crisp even when the free camera dives close)
    vec3 upDir = normalize(vWorldPos - uCenter);
    float detail = fbm3(upDir * 88.0 + 3.0);
    float detail2 = fbm3(upDir * 230.0 + 17.0);

    vec3 land = texture2D(uDay, vUv).rgb;
    vec2 cuv = vec2(fract(vUv.x + uTime * 0.00055), vUv.y);
    float cl = texture2D(uClouds, cuv).r;
    float clEdge = cl + (detail - 0.5) * 0.24 + (detail2 - 0.5) * 0.10;
    float cloud = smoothstep(0.24, 0.84, clEdge) * 0.86;
    float ocean = texture2D(uSpec, vUv).r;

    vec3 H = normalize(V + uSunDir);
    float glint = pow(max(dot(N, H), 0.0), 90.0) * ocean * lit;

    vec3 surf = land * (0.025 + 0.92 * lit);
    // terrain micro contrast: stronger on land, gentle on open water
    surf *= mix(1.0, 0.82 + 0.38 * detail + 0.12 * detail2, (1.0 - ocean * 0.72));
    surf += vec3(0.0, 0.010, 0.035) * ocean * (0.3 + 0.7 * lit);
    surf += vec3(1.0, 0.78, 0.52) * glint * 0.9;
    vec3 cloudCol = vec3(1.0, 0.975, 0.94) * (0.022 + 0.90 * lit) * (0.86 + 0.24 * detail2);
    surf = mix(surf, cloudCol, cloud);

    vec3 night = texture2D(uNight, vUv).rgb * 2.2 + land * 0.012;
    vec3 col = mix(night, surf, dayK);

    // Rayleigh limb haze & bright atmospheric edge on the day side
    float fres = 1.0 - max(dot(N, V), 0.0);
    col += vec3(0.12, 0.30, 0.78) * pow(fres, 3.8) * (0.10 + 0.38 * lit);
    col += vec3(0.40, 0.60, 1.0) * pow(fres, 6.0) * 0.36 * lit;
    // warm scattering near the terminator
    col += vec3(1.0, 0.42, 0.16) * smoothstep(0.32, 0.0, abs(ndl)) * (0.05 + 0.20 * cloud) * 0.55;
    gl_FragColor = vec4(col, 1.0);
  }`;

const ATMO_VERT = /* glsl */`
  varying vec3 vWorldPos; varying vec3 vWorldNormal;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const ATMO_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uSunDir; uniform vec3 uCenter; uniform vec3 uColorDay; uniform vec3 uColorWarm;
  uniform float uBlend;
  varying vec3 vWorldPos; varying vec3 vWorldNormal;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float rim = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 2.3);
    vec3 up = normalize(vWorldPos - uCenter);
    float sunSide = smoothstep(-0.45, 0.65, dot(up, uSunDir));
    vec3 col = mix(uColorDay * 0.42, mix(uColorDay, uColorWarm, 0.07) * 1.12, sunSide) * 1.32;
    float a = rim * uBlend * (0.42 + 0.58 * sunSide);
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  }`;

/* --------------------------------------------------------------------------
 *  Environment
 * ------------------------------------------------------------------------ */
export class Environment {
  constructor(scene, renderer, mats, tex, assets = null) {
    this.scene = scene;
    this.renderer = renderer;
    this.mats = mats;
    this.tex = tex;
    this.assets = assets;

    this.root = new THREE.Group(); this.root.name = 'Environment';
    scene.add(this.root);
    // Everything close to the ground (ocean, terrain, apron, tank farm, buildings, lamps)
    // lives in localGroup and is cross-faded out as the curved Earth globe takes over.
    this.localGroup = new THREE.Group(); this.localGroup.name = 'LocalSite';
    this.root.add(this.localGroup);
    this.localMats = [];
    this._localMode = -1;
    this.oceanMat = null;
    this.ocean = null;
    this.earthMesh = null;
    this.atmoMesh = null;

    this.sunDir = new THREE.Vector3(-0.71, 0.07, -0.70).normalize();
    // Earth is lit by a slightly higher 'afternoon' sun so the day side reads clearly from orbit
    this.earthSunDir = new THREE.Vector3(-0.30, 0.72, -0.62).normalize();
    this.atmo = {
      zenith: new THREE.Color('#050f24'),
      mid: new THREE.Color('#2b2f66'),
      low: new THREE.Color('#a34c6e'),
      horizon: new THREE.Color('#ff8f54'),
      sun: new THREE.Color('#ffab62'),
      cloudDark: new THREE.Color('#3b3357'),
      cloudLit: new THREE.Color('#ff8b5e')
    };

    this._buildSky();
    this._buildOcean();
    this._buildLand();
    this._buildCoastalProps();
    this._buildApron();
    this._buildTankFarm();
    this._buildBuildings();
    this._buildPadLamps();
    this._buildEarth();
    this._buildLights();
    this._buildEnvMap();
    this._applyLocalMode(0);
  }

  _registerLocal(mat) {
    if (!mat) return mat;
    if (!this.localMats.some(e => e.mat === mat)) {
      this.localMats.push({
        mat,
        baseOpacity: mat.opacity !== undefined ? mat.opacity : 1,
        baseTransparent: !!mat.transparent,
        baseDepthWrite: mat.depthWrite
      });
    }
    return mat;
  }

  _applyLocalMode(mode) {
    if (this._localMode === mode) return;
    this._localMode = mode;
    if (mode === 0) {
      this.localGroup.visible = true;
      for (const e of this.localMats) {
        const m = e.mat;
        m.transparent = e.baseTransparent;
        m.opacity = e.baseOpacity;
        m.depthWrite = e.baseDepthWrite;
        if (m.uniforms && m.uniforms.uOpacity) m.uniforms.uOpacity.value = 1;
      }
    } else if (mode === 2) {
      this.localGroup.visible = false;
    } else {
      this.localGroup.visible = true;
      for (const e of this.localMats) {
        e.mat.transparent = true;
        e.mat.depthWrite = false;
      }
    }
  }

  /* -------------------------------- sky ------------------------------- */
  _buildSky() {
    this.skyUniforms = {
      uTime: { value: 0 }, uSpace: { value: 0 },
      uSunDir: { value: this.sunDir.clone() },
      uZenith: { value: this.atmo.zenith.clone() },
      uMid: { value: this.atmo.mid.clone() },
      uLow: { value: this.atmo.low.clone() },
      uHorizon: { value: this.atmo.horizon.clone() },
      uSunColor: { value: this.atmo.sun.clone() },
      uCloudDark: { value: this.atmo.cloudDark.clone() },
      uCloudLit: { value: this.atmo.cloudLit.clone() }
    };
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: this.skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 32), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }

  /* ------------------------------- ocean ------------------------------ */
  _buildOcean() {
    const oceanAssets = (this.assets && this.assets.ocean) || null;
    const fallback = (r, g, b) => {
      const c = document.createElement('canvas'); c.width = c.height = 4;
      const ctx = c.getContext('2d'); ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(0, 0, 4, 4);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    };
    const normalTex = (oceanAssets && oceanAssets.normal) || fallback(128, 128, 255);
    const detailTex = (oceanAssets && oceanAssets.detail) || fallback(128, 128, 128);
    const foamTex = (oceanAssets && oceanAssets.foam) || fallback(80, 80, 80);
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    for (const t of [normalTex, detailTex, foamTex]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = maxAniso;
      t.needsUpdate = true;
    }
    this.oceanUniforms = {
      uTime: { value: 0 }, uSpace: { value: 0 }, uOpacity: { value: 1 },
      uNormal: { value: normalTex }, uDetail: { value: detailTex }, uFoam: { value: foamTex },
      uSunDir: { value: this.sunDir.clone() },
      uSunColor: { value: new THREE.Color('#ffb066').multiplyScalar(1.9) },
      uDeep: { value: new THREE.Color('#051626') },
      uShallow: { value: new THREE.Color('#0d3146') },
      uHorizon: { value: new THREE.Color('#ff9958') },
      uZenith: { value: new THREE.Color('#101c36') },
      uFogColor: { value: new THREE.Color('#b87a6c') },
      uFogDensity: { value: 0.00009 }
    };
    // 90 km plane: beyond ~25 km the sea is fully fogged; a tighter quad keeps
    // interpolated world coordinates precise, which also helps texture stability.
    const geo = new THREE.PlaneGeometry(90000, 90000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: this.oceanUniforms, vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG, fog: false,
      transparent: false, depthWrite: true,
      // push the sea back in the depth buffer so the coplanar coast layers (land /
      // beach / apron / roads) always win instead of z-fighting at 1-10 km range
      polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8
    });
    this.ocean = new THREE.Mesh(geo, this.oceanMat);
    this.ocean.position.y = -1.0;
    this.ocean.frustumCulled = false;
    this.ocean.renderOrder = -5;
    this.localGroup.add(this.ocean);
    this._registerLocal(this.oceanMat);
  }

  /* ------------------------------- land ------------------------------- */
  _buildLand() {
    const coast = (x) => -390 - 0.04 * x + 85 * Math.sin(x * 0.00055) + 38 * Math.sin(x * 0.0019 + 1.3);
    const shape = new THREE.Shape();
    const X0 = -22000, X1 = 22000, ZF = 22000;
    shape.moveTo(X0, -coast(X0));
    for (let x = X0; x <= X1; x += 500) shape.lineTo(x, -coast(x));
    shape.lineTo(X1, -ZF); shape.lineTo(X0, -ZF); shape.closePath();
    const geo = new THREE.ShapeGeometry(shape, 12);
    geo.rotateX(-Math.PI / 2);
    this.tex.terrain.repeat.set(1 / 900, 1 / 900);
    const terrainMat = this._registerLocal(this.mats.terrain.clone());
    terrainMat.map = this.tex.terrain;
    terrainMat.polygonOffset = true; terrainMat.polygonOffsetFactor = 1; terrainMat.polygonOffsetUnits = 2;
    const land = new THREE.Mesh(geo, terrainMat);
    land.position.y = 0.06; land.receiveShadow = true;
    this.localGroup.add(land);

    // narrow sandy beach strip along the coast — reuses aerial_beach_01 PBR textures
    const beachPts = [];
    for (let x = -3500; x <= 3500; x += 120) beachPts.push([x, coast(x)]);
    const bGeo = new THREE.BufferGeometry();
    const verts = [], uvs = [], idx = [];
    const UVX = 22, UVZ = 22;
    beachPts.forEach(([x, z], i) => {
      verts.push(x, 0.08, z + 6, x, 0.05, z - 55);
      uvs.push(x / UVX, (z + 6) / UVZ, x / UVX, (z - 55) / UVZ);
      if (i < beachPts.length - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    bGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    bGeo.setIndex(idx); bGeo.computeVertexNormals();
    const coastTex = (this.assets && this.assets.coast) || null;
    let beachMat;
    if (coastTex) {
      const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
      for (const t of [coastTex.diffuse, coastTex.normal, coastTex.rough]) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = maxAniso;
        t.needsUpdate = true;
      }
      beachMat = new THREE.MeshStandardMaterial({
        color: 0xb7a894, map: coastTex.diffuse, normalMap: coastTex.normal, roughnessMap: coastTex.rough,
        roughness: 0.96, metalness: 0, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
      });
      beachMat.normalScale.set(0.55, 0.55);
    } else {
      beachMat = new THREE.MeshStandardMaterial({ color: 0x8b785b, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    }
    this._registerLocal(beachMat);
    const beach = new THREE.Mesh(bGeo, beachMat);
    beach.receiveShadow = true;
    this.localGroup.add(beach);

    // service roads
    const roadGeos = [];
    const road = (x, z, w, len, ry = 0) => {
      const b = new THREE.BoxGeometry(len, 0.08, w); b.rotateY(ry); b.translate(x, 0.15, z); roadGeos.push(b);
    };
    road(96, 14, 9, 155, 0);            // main access road (east)
    road(44, 58, 8, 72, 0.95);          // spur toward integration building
    road(70, -12, 6.5, 48, 0.1);        // spur to tank farm
    road(-30, 62, 5, 80, 1.2);          // west service road
    const roadMat = this._registerLocal(this.mats.asphalt.clone());
    roadMat.polygonOffset = true; roadMat.polygonOffsetFactor = -2; roadMat.polygonOffsetUnits = -4;
    mesh(mergeGeos(roadGeos), roadMat, { parent: this.localGroup, receive: true });
  }

  /* ------------------------ coastal props ---------------------------- */
  /* Reuses starbase_env coast_line_01 / coastal_cliff_01 / coast_land_rocks_02
   * (decimated offline by tools/convert_coast_assets.py). Instances are merged
   * per asset into one mesh to keep draw calls low. */
  _buildCoastalProps() {
    const models = this.assets && this.assets.models;
    const props = this.assets && this.assets.coast && this.assets.coast.props;
    if (!models || !props) return;
    const coastZ = (x) => -390 - 0.04 * x + 85 * Math.sin(x * 0.00055) + 38 * Math.sin(x * 0.0019 + 1.3);
    const coastSlope = (x) => -0.04 + 85 * 0.00055 * Math.cos(x * 0.00055) + 38 * 0.0019 * Math.cos(x * 0.0019 + 1.3);
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());

    const makeMat = (set, tint = [1, 1, 1]) => {
      for (const t of [set.diffuse, set.normal, set.rough]) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = maxAniso;
        t.needsUpdate = true;
      }
      const mat = new THREE.MeshStandardMaterial({
        map: set.diffuse, normalMap: set.normal, roughnessMap: set.rough,
        roughness: 0.96, metalness: 0, side: THREE.DoubleSide,
        // strong negative offset keeps the terrain props cleanly in front of the
        // beach/terrain layers at 0.5–2 km viewing distances (no z-fighting)
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
      });
      mat.normalScale.set(0.7, 0.7);
      mat.envMapIntensity = 0.35;
      // the source scans are darker than the dusk-lit sand; lift them to sit naturally in the scene
      mat.color.setRGB(tint[0], tint[1], tint[2]);
      return this._registerLocal(mat);
    };

    const addMerged = (geo, mat, placements) => {
      if (!geo) return null;
      const parts = placements.map(p => {
        const g = geo.clone();
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx || 0, p.ry || 0, p.rz || 0));
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(p.x, p.y, p.z), q,
          new THREE.Vector3(p.sx || p.s || 1, p.sy || p.s || 1, p.sz || p.s || 1)
        );
        g.applyMatrix4(m);
        return g;
      });
      const merged = mergeGeos(parts);
      const m = new THREE.Mesh(merged, mat);
      m.receiveShadow = true;
      this.localGroup.add(m);
      return m;
    };

    const rnd = rng(20261215);

    // 1) sand-dune / beach berm ridges from coast_line_01 (large scattered
    //    tiles partially buried in the flat beach; spacing > scaled width so
    //    tiles never overlap or z-fight)
    {
      const placements = [];
      for (const [x0, x1] of [[-1320, -980], [980, 1320]]) {
        for (let x = x0; x <= x1; x += 112) {
          const dzdx = coastSlope(x);
          placements.push({
            x: x + (rnd() - 0.5) * 6,
            y: -1.1 + rnd() * 0.06,
            z: coastZ(x) - 10 + (rnd() - 0.5) * 8,
            ry: Math.PI - Math.atan(dzdx) + (rnd() - 0.5) * 0.10,
            s: 1.72 + rnd() * 0.06
          });
        }
      }
      addMerged(models.coastLine, makeMat(props.line, [2.4, 2.2, 1.9]), placements);
    }

    // 2) rock bluffs from coastal_cliff_01 on the landward side of the coast
    //    (two clusters flanking the pad; spacing 120 m > scaled 92 m)
    {
      const placements = [];
      for (const [x0, x1] of [[-820, -340], [340, 820]]) {
        for (let x = x0; x <= x1; x += 120) {
          const dzdx = coastSlope(x);
          placements.push({
            x: x + (rnd() - 0.5) * 5,
            y: -1.0,
            z: coastZ(x) + 36 + (rnd() - 0.5) * 6,
            ry: Math.PI - Math.atan(dzdx) + (rnd() - 0.5) * 0.06,
            sx: 0.98 + rnd() * 0.06, sy: 0.75 + rnd() * 0.35, sz: 1.0 + rnd() * 0.25
          });
        }
      }
      addMerged(models.coastCliff, makeMat(props.cliff, [2.2, 2.0, 1.8]), placements);
    }

    // 3) small rock clusters from coast_land_rocks_02 scattered along the beach
    //    (one per 62 m slot so instances stay well separated)
    {
      const placements = [];
      const N = 36;
      for (let i = 0; i < N; i++) {
        const x = -1100 + (i + 0.5) * (2200 / N) + (rnd() - 0.5) * 30;
        const z = coastZ(x) - 40 + rnd() * 44;
        const s = 0.5 + rnd() * 0.5;
        placements.push({
          x, y: 0.02 + rnd() * 0.03, z,
          ry: rnd() * TAU, rx: (rnd() - 0.5) * 0.10, rz: (rnd() - 0.5) * 0.10,
          sx: s * (0.8 + rnd() * 0.4), sy: s * (0.7 + rnd() * 0.4), sz: s * (0.8 + rnd() * 0.4)
        });
      }
      addMerged(models.coastRocks, makeMat(props.rocks, [2.0, 1.8, 1.6]), placements);
    }
  }

  /* ------------------------------- apron ------------------------------ */
  _buildApron() {
    const apronMat = this._registerLocal(this.mats.concrete.clone());
    apronMat.polygonOffset = true; apronMat.polygonOffsetFactor = -2; apronMat.polygonOffsetUnits = -4;
    const apron = mesh(new THREE.PlaneGeometry(132, 132), apronMat, { parent: this.localGroup, receive: true });
    apron.rotation.x = -Math.PI / 2; apron.position.set(0, 0.155, 0);

    // dark gravel ring around the concrete apron for a softer transition
    const ringGeo = new THREE.RingGeometry(66, 86, 64);
    const ringMat = this._registerLocal(new THREE.MeshStandardMaterial({ color: 0x4a4438, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    const ring = mesh(ringGeo, ringMat, { parent: this.localGroup, receive: true });
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.13;
  }

  /* ----------------------------- tank farm ---------------------------- */
  _buildTankFarm() {
    const M = this.mats;
    const white = [], blue = [], dark = [];
    const cols = 4, rows = 3;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        if (c === 0 && r === 1) continue; // leave a gap for equipment
        const x = 84 + c * 15.5, z = -26 + r * 20;
        const h = 14 + ((c + r) % 2) * 2.5, rad = 4.1;
        const cyl = new THREE.CylinderGeometry(rad, rad, h, 24, 1, true);
        cyl.translate(x, h / 2 + 0.2, z); white.push(cyl);
        const dome = new THREE.SphereGeometry(rad, 24, 10, 0, TAU, 0, Math.PI / 2);
        dome.scale(1, 0.55, 1); dome.translate(x, h + 0.2, z); white.push(dome);
        const band = new THREE.CylinderGeometry(rad + 0.04, rad + 0.04, 0.9, 24, 1, true);
        band.translate(x, h * 0.82, z); blue.push(band);
        const base = new THREE.CylinderGeometry(rad + 0.6, rad + 0.7, 0.5, 24);
        base.translate(x, 0.45, z); dark.push(base);
        // top railing ring
        const rail = new THREE.TorusGeometry(rad - 0.15, 0.07, 6, 24);
        rail.rotateX(Math.PI / 2); rail.translate(x, h + 0.22, z); dark.push(rail);
      }
    }
    // horizontal tanks
    for (const [x, z, len] of [[78, 42, 17], [80, 49.5, 17]]) {
      const c = new THREE.CylinderGeometry(2.7, 2.7, len, 20);
      c.rotateZ(Math.PI / 2); c.translate(x, 3.4, z); white.push(c);
      for (const s of [-1, 1]) {
        const cap = new THREE.SphereGeometry(2.7, 20, 12, 0, TAU, 0, Math.PI / 2);
        cap.rotateZ(-Math.PI / 2 * s); cap.scale(1, 0.55, 1); cap.translate(x + s * len / 2, 3.4, z); white.push(cap);
      }
      for (const dx of [-5, 5]) {
        const saddle = new THREE.BoxGeometry(1.2, 2.2, 3.4); saddle.translate(x + dx, 1.3, z); dark.push(saddle);
      }
    }
    const whiteMat = this._registerLocal(M.tankWhite.clone());
    const blueMat = this._registerLocal(M.tankBlue.clone());
    const darkMat = this._registerLocal(M.towerDark.clone());
    const pipeMat = this._registerLocal(M.towerLight.clone());
    mesh(mergeGeos(white), whiteMat, { parent: this.localGroup, cast: true, receive: true });
    mesh(mergeGeos(blue), blueMat, { parent: this.localGroup });
    mesh(mergeGeos(dark), darkMat, { parent: this.localGroup, cast: false });

    // small pipes between tanks
    const pipes = [];
    for (let c = 0; c < 3; c++) {
      const x = 84 + c * 15.5;
      const p = new THREE.CylinderGeometry(0.25, 0.25, 38, 8);
      p.rotateX(Math.PI / 2); p.translate(x + 4.6, 1.0, -6); pipes.push(p);
    }
    mesh(mergeGeos(pipes), pipeMat, { parent: this.localGroup });
  }

  /* ----------------------------- buildings ---------------------------- */
  _buildBuildings() {
    const M = this.mats;
    const R = this.localGroup;
    const whiteMat = this._registerLocal(M.whitePaint.clone());
    const roofMat = this._registerLocal(M.roofDark.clone());
    const darkMat = this._registerLocal(M.towerDark.clone());
    const glowMat = this._registerLocal(M.windowGlow.clone());
    const pipeMat = this._registerLocal(M.towerLight.clone());

    // main integration / hangar building
    const bg = new THREE.Group(); bg.position.set(120, 0, 100); bg.rotation.y = -0.1; R.add(bg);
    mesh(new THREE.BoxGeometry(46, 16, 72), whiteMat, { parent: bg, cast: true, receive: true }).position.y = 8.2;
    mesh(new THREE.BoxGeometry(47.2, 1.0, 73.2), roofMat, { parent: bg }).position.y = 16.6;
    mesh(new THREE.BoxGeometry(0.6, 12.5, 19), darkMat, { parent: bg }).position.set(-23.3, 6.4, -19);
    mesh(new THREE.BoxGeometry(0.6, 12.5, 19), darkMat, { parent: bg }).position.set(-23.3, 6.4, 16);
    mesh(new THREE.BoxGeometry(0.35, 1.1, 56), glowMat, { parent: bg }).position.set(-23.2, 13.3, 0);
    for (let k = -3; k <= 3; k++) {
      mesh(new THREE.BoxGeometry(0.35, 2.2, 5.4), glowMat, { parent: bg }).position.set(-23.25, 5.0, k * 9.5);
    }

    // low assembly building
    const b2 = new THREE.Group(); b2.position.set(92, 0, 64); b2.rotation.y = 0.22; R.add(b2);
    mesh(new THREE.BoxGeometry(20, 9, 30), whiteMat, { parent: b2, cast: true, receive: true }).position.y = 4.7;
    mesh(new THREE.BoxGeometry(21, 0.7, 31), roofMat, { parent: b2 }).position.y = 9.5;
    mesh(new THREE.BoxGeometry(0.3, 1.0, 22), glowMat, { parent: b2 }).position.set(-10.1, 7.0, 0);

    // mission control bunker near the pad
    const b3 = new THREE.Group(); b3.position.set(-44, 0, 64); b3.rotation.y = 0.5; R.add(b3);
    mesh(new THREE.BoxGeometry(18, 6.5, 12), whiteMat, { parent: b3, cast: true, receive: true }).position.y = 3.4;
    mesh(new THREE.BoxGeometry(19, 0.6, 13), roofMat, { parent: b3 }).position.y = 6.95;
    mesh(new THREE.BoxGeometry(0.3, 1.0, 8.5), glowMat, { parent: b3 }).position.set(9.1, 4.4, 0);
    mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 8), pipeMat, { parent: b3 }).position.set(-6, 10, 3);

    // small utility sheds near the pad
    for (const [x, z, ry] of [[58, 70, 0.2], [62, 60, 0.1], [-58, -28, 0.6]]) {
      const s = new THREE.Group(); s.position.set(x, 0, z); s.rotation.y = ry; R.add(s);
      mesh(new THREE.BoxGeometry(5.5, 3.0, 4), whiteMat, { parent: s, cast: true }).position.y = 1.65;
      mesh(new THREE.BoxGeometry(6, 0.3, 4.5), roofMat, { parent: s }).position.y = 3.25;
    }
  }

  /* --------------------------- small pad lamps ------------------------ */
  _buildPadLamps() {
    const M = this.mats;
    const poleMat = this._registerLocal(M.towerDark.clone());
    const bulbMat = this._registerLocal(M.bulbWarm.clone());
    const poles = [], heads = [];
    const spots = [[48, 26], [26, 56], [-44, 22], [-24, 54], [54, -18], [10, -58], [-52, -34]];
    for (const [x, z] of spots) {
      const p = new THREE.CylinderGeometry(0.1, 0.16, 6.5, 8); p.translate(x, 3.25, z); poles.push(p);
      const h = new THREE.BoxGeometry(0.7, 0.18, 0.4); h.translate(x, 6.55, z); heads.push(h);
    }
    mesh(mergeGeos(poles), poleMat, { parent: this.localGroup });
    mesh(mergeGeos(heads), poleMat, { parent: this.localGroup });
    for (const [x, z] of spots) {
      const b = mesh(new THREE.SphereGeometry(0.2, 8, 6), bulbMat, { parent: this.localGroup });
      b.position.set(x, 6.38, z);
    }
  }

  /* --------------------------- curved Earth globe --------------------- */
  _buildEarth() {
    const R = 115000;
    this.earthRadius = R;
    this.earthGroup = new THREE.Group(); this.earthGroup.name = 'EarthGlobe';
    this.scene.add(this.earthGroup);

    const a = (this.assets && this.assets.earth) || {};
    const fallback = () => {
      const c = document.createElement('canvas'); c.width = c.height = 8;
      const g = c.getContext('2d'); g.fillStyle = '#123456'; g.fillRect(0, 0, 8, 8);
      const t = new THREE.CanvasTexture(c); return t;
    };
    const day = a.day || fallback(), clouds = a.clouds || fallback(), night = a.night || fallback(), spec = a.spec || fallback();
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    for (const t of [day, clouds, night, spec]) { t.anisotropy = maxAniso; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; }

    this.earthUniforms = {
      uDay: { value: day }, uNight: { value: night }, uClouds: { value: clouds }, uSpec: { value: spec },
      uSunDir: { value: this.earthSunDir.clone() }, uCenter: { value: new THREE.Vector3(0, -R, 0) }, uTime: { value: 0 }
    };
    const earthMat = new THREE.ShaderMaterial({
      uniforms: this.earthUniforms, vertexShader: EARTH_VERT, fragmentShader: EARTH_FRAG, fog: false
    });
    const earthGeo = new THREE.SphereGeometry(R, 192, 96);
    this.earthMesh = new THREE.Mesh(earthGeo, earthMat);
    this.earthMesh.position.set(0, -R, 0);
    this.earthMesh.frustumCulled = false;
    this.earthMesh.visible = false;
    this.earthGroup.add(this.earthMesh);

    // Align the globe so that the launch site (Boca Chica, TX: 25.96°N, 97.15°W) sits at the top (+Y)
    // and the Gulf of Mexico / Atlantic side points toward the dark ocean horizon (-Z / -X).
    {
      const RAD = Math.PI / 180;
      const lat0 = 25.96 * RAD, lon0 = -97.15 * RAD;
      const toVec = (lat, lon) => new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)).normalize();
      const v0 = toVec(lat0, lon0);
      const q1 = new THREE.Quaternion().setFromUnitVectors(v0, new THREE.Vector3(0, 1, 0));
      const east = new THREE.Vector3(-Math.sin(lon0), 0, -Math.cos(lon0)).applyQuaternion(q1);
      const cur = Math.atan2(east.x, east.z);
      const want = Math.atan2(-0.42, -0.91);           // desired azimuth for "east" (toward the Gulf in the background)
      const q2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), want - cur);
      const q = q2.multiply(q1);
      this.earthMesh.quaternion.copy(q);
      this.earthQuat = q;
    }

    // thin additive atmosphere shell → blue limb glow just outside the silhouette
    this.atmoUniforms = {
      uSunDir: { value: this.earthSunDir.clone() },
      uCenter: { value: new THREE.Vector3(0, -R, 0) },
      uColorDay: { value: new THREE.Color('#2e6cf0') },
      uColorWarm: { value: new THREE.Color('#ff9d6b') },
      uBlend: { value: 0 }
    };
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: this.atmoUniforms, vertexShader: ATMO_VERT, fragmentShader: ATMO_FRAG, fog: false,
      side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    this.atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(R + 420, 128, 72), atmoMat);
    this.atmoMesh.position.copy(this.earthMesh.position);
    this.atmoMesh.quaternion.copy(this.earthQuat);
    this.atmoMesh.frustumCulled = false;
    this.atmoMesh.renderOrder = 3;
    this.atmoMesh.visible = false;
    this.earthGroup.add(this.atmoMesh);
  }

  /* ------------------------------- lights ----------------------------- */
  _buildLights() {
    const L = this.lights = new THREE.Group(); L.name = 'Lights';
    this.scene.add(L);

    this.hemi = new THREE.HemisphereLight(0x86a2e6, 0x3a2a24, 0.8);
    L.add(this.hemi);

    // low warm sun
    this.sunLight = new THREE.DirectionalLight(0xffb07a, 2.35);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(210).add(V(0, 62, 0));
    this.sunLight.target.position.set(0, 62, 0);
    L.add(this.sunLight, this.sunLight.target);
    this.sunLight.castShadow = true;
    const sc = this.sunLight.shadow.camera;
    sc.left = -62; sc.right = 62; sc.top = 82; sc.bottom = -46; sc.near = 30; sc.far = 430;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.06;

    // cool fill from camera side
    this.fillLight = new THREE.DirectionalLight(0x8fa9e8, 0.75);
    this.fillLight.position.set(90, 70, 150);
    L.add(this.fillLight);
    // warm bounce from the sunset sky on the camera-facing side
    this.warmFill = new THREE.DirectionalLight(0xffb388, 0.72);
    this.warmFill.position.set(150, 28, 120);
    L.add(this.warmFill);

    // pad floodlights (cool white spots on the rocket)
    this.spots = [];
    const spotDefs = [
      { pos: [-42, 25.2, 32], tgt: [0, 92, 0], intensity: 2600 },
      { pos: [36, 25.2, 48], tgt: [0, 48, 0], intensity: 2300 },
      { pos: [-14, 25.2, -48], tgt: [0, 110, 0], intensity: 1700 }
    ];
    for (const d of spotDefs) {
      const sp = new THREE.SpotLight(0xd6e5ff, d.intensity, 320, 0.34, 0.75, 1.6);
      sp.position.set(...d.pos); sp.target.position.set(...d.tgt);
      L.add(sp, sp.target); this.spots.push(sp);
    }

    // soft warm glows from the tank farm & buildings
    this.farmLight = new THREE.PointLight(0xffc27a, 260, 140, 1.8);
    this.farmLight.position.set(88, 14, 10);
    L.add(this.farmLight);
  }

  /* -------------------------- environment map ------------------------- */
  _buildEnvMap() {
    const envScene = new THREE.Scene();
    const skyMat = this.skyMat.clone();
    skyMat.uniforms = THREE.UniformsUtils.clone(this.skyMat.uniforms);
    skyMat.uniforms.uSpace.value = 0.0;
    skyMat.uniforms.uTime.value = 0.0;
    skyMat.depthWrite = false;
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(380, 24), new THREE.MeshBasicMaterial({ color: 0x1e1c22 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -20; envScene.add(ground);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(16, 16, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf99').multiplyScalar(6) }));
    sun.position.copy(this.sunDir).multiplyScalar(330); envScene.add(sun);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const rt = pmrem.fromScene(envScene, 0.035, 0.1, 900);
    this.scene.environment = rt.texture;
    pmrem.dispose();
    envScene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }

  /* ------------------------------- update ----------------------------- */
  update({ simT, spaceK, camera, realT }) {
    /* ---------------- height driven hand-over: local coast → Earth globe ---------------- */
    const camH = Math.max(0, camera.position.y);
    const blend = smoothstep(430, 760, camH);
    this.earthBlend = blend;
    const mode = blend <= 0.001 ? 0 : blend >= 0.999 ? 2 : 1;
    if (mode !== this._localMode) this._applyLocalMode(mode);
    const showEarth = mode !== 0 && !!this.earthMesh;
    if (this.earthMesh) {
      this.earthMesh.visible = showEarth;
      this.atmoMesh.visible = showEarth;
    }
    if (mode === 1) {
      const a = 1 - blend;
      for (const e of this.localMats) {
        if (e.mat.uniforms && e.mat.uniforms.uOpacity) e.mat.uniforms.uOpacity.value = a;
        else e.mat.opacity = e.baseOpacity * a;
      }
    }
    if (showEarth) {
      this.earthUniforms.uTime.value = realT;       // slow cloud drift
      this.atmoUniforms.uBlend.value = blend;
    }

    /* ---------------- sky & ocean ---------------- */
    this.sky.position.copy(camera.position);
    this.skyUniforms.uTime.value = realT;
    this.skyUniforms.uSpace.value = spaceK;

    // water waves are driven by simulation time so the sea is stable & fully scrubbable;
    // hold the sea perfectly still during the first 20 s (T-30 → T-10)
    this.oceanUniforms.uTime.value = Math.max(simT, -10);
    this.oceanUniforms.uSpace.value = spaceK;

    const duskFog = this._duskFog || (this._duskFog = new THREE.Color().setRGB(0.28, 0.13, 0.11));
    const spaceFog = this._spaceFog || (this._spaceFog = new THREE.Color().setRGB(0.022, 0.055, 0.130));
    const fogCol = this._fogTmp || (this._fogTmp = new THREE.Color());
    fogCol.copy(duskFog).lerp(spaceFog, spaceK);

    this.oceanUniforms.uFogDensity.value = lerp(0.000085, 0.000115, spaceK);
    this.oceanUniforms.uFogColor.value.copy(fogCol);

    // scene fog transitions to the blue atmospheric limb at altitude
    this.scene.fog.color.copy(fogCol);
    this.scene.fog.density = lerp(0.000105, 0.00005, spaceK);

    /* ---------------- light response to altitude / space ---------------- */
    if (!this._lc) {
      this._lc = {
        sunDusk: new THREE.Color('#ffb07a'), sunSpace: new THREE.Color('#fff3e6'),
        fillDusk: new THREE.Color('#8fa9e8'), fillSpace: new THREE.Color('#ffecd8'),
        warmDusk: new THREE.Color('#ffb388'), warmSpace: new THREE.Color('#c9d9ff'),
        steelDusk: new THREE.Color('#e4e8ef'), steelSpace: new THREE.Color('#f4f6f9')
      };
    }
    const lc = this._lc;
    this.sunLight.color.copy(lc.sunDusk).lerp(lc.sunSpace, spaceK * 0.85);
    this.sunLight.intensity = lerp(2.35, 3.1, spaceK);
    this.hemi.intensity = lerp(0.8, 0.6, spaceK);
    this.fillLight.color.copy(lc.fillDusk).lerp(lc.fillSpace, spaceK);
    this.fillLight.intensity = lerp(0.75, 1.15, spaceK);
    this.warmFill.color.copy(lc.warmDusk).lerp(lc.warmSpace, spaceK);
    this.warmFill.intensity = lerp(0.72, 0.55, spaceK);

    // legacy procedural materials (not used by the GLB rocket, kept harmless)
    for (const m of [this.mats.steel, this.mats.steelShip, this.mats.steelNose]) {
      m.color.copy(lc.steelDusk).lerp(lc.steelSpace, spaceK);
      m.envMapIntensity = 1.0;
      m.metalness = lerp(0.95, 0.34, spaceK);
      m.roughness = lerp(0.46, 0.5, spaceK);
    }

    // warm site lights fade with the local ground
    if (this.farmLight) this.farmLight.intensity = 260 * (1 - blend);

    // blinking aviation beacons
    const blink = Math.sin(realT * 2.4) > 0.2 ? 1 : 0.1;
    this.mats.beaconRed.emissiveIntensity = 3.3 * (0.25 + 0.75 * blink);
  }
}
