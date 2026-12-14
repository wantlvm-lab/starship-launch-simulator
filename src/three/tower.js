import * as THREE from '../../vendor/three.module.js';
import { MISSION } from '../config.js';
import { V, TAU, group, mesh, barGeometry, mergeGeos, lerp, clamp, rng } from './geometry.js';

const MAX_ARM_ANGLE = 0.5;
const INNER_RING = 6.05;

/* --------------------------------------------------------------------------
 *  Chopstick arm truss (built along +X, pivot at local origin)
 *  side = +1 → right arm (pivot at +Z, contact pads face -Z)
 *  side = -1 → left arm  (pivot at -Z, contact pads face +Z)
 * ------------------------------------------------------------------------ */
function buildArmGeometry(side) {
  const geos = [];
  const L = 26.2, yH = 1.05, zH = 0.58, T = 0.34;
  const x0 = 0.55;
  // four chords
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    geos.push(barGeometry(V(x0, sy * yH, sz * zH), V(L, sy * yH, sz * zH), T, T));
  }
  const bays = 10;
  for (let i = 0; i <= bays; i++) {
    const x = lerp(x0, L, i / bays);
    // verticals on both sides
    geos.push(barGeometry(V(x, -yH, zH), V(x, yH, zH), 0.2, 0.24));
    geos.push(barGeometry(V(x, -yH, -zH), V(x, yH, -zH), 0.2, 0.24));
    // cross members
    geos.push(barGeometry(V(x, yH, -zH), V(x, yH, zH), 0.2, 0.24));
    geos.push(barGeometry(V(x, -yH, -zH), V(x, -yH, zH), 0.2, 0.24));
    if (i < bays) {
      const xn = lerp(x0, L, (i + 1) / bays);
      const flip = i % 2 === 0;
      // diagonals on +Z and -Z faces
      geos.push(barGeometry(V(x, flip ? -yH : yH, zH), V(xn, flip ? yH : -yH, zH), 0.16, 0.2));
      geos.push(barGeometry(V(x, flip ? -yH : yH, -zH), V(xn, flip ? yH : -yH, -zH), 0.16, 0.2));
      // diagonals on top & bottom
      geos.push(barGeometry(V(x, yH, flip ? -zH : zH), V(xn, yH, flip ? zH : -zH), 0.16, 0.18));
      geos.push(barGeometry(V(x, -yH, flip ? -zH : zH), V(xn, -yH, flip ? zH : -zH), 0.16, 0.18));
    }
  }
  // top service walkway
  const deck = new THREE.BoxGeometry(L - 1.4, 0.14, 1.45);
  deck.translate((x0 + L) / 2, yH + 0.24, 0);
  geos.push(deck);
  // railings (thin)
  for (let i = 0; i <= 8; i++) {
    const x = lerp(x0 + 1.0, L - 0.6, i / 8);
    geos.push(barGeometry(V(x, yH + 0.3, -0.68), V(x, yH + 1.05, -0.68), 0.07, 0.07));
    geos.push(barGeometry(V(x, yH + 0.3, 0.68), V(x, yH + 1.05, 0.68), 0.07, 0.07));
  }
  geos.push(barGeometry(V(x0 + 1, yH + 1.05, -0.68), V(L - 0.6, yH + 1.05, -0.68), 0.07, 0.07));
  geos.push(barGeometry(V(x0 + 1, yH + 1.05, 0.68), V(L - 0.6, yH + 1.05, 0.68), 0.07, 0.07));
  // heavy nose block at the tip
  const nose = new THREE.BoxGeometry(1.15, 2.5, 1.72);
  nose.translate(L + 0.1, 0.1, 0);
  geos.push(nose);
  const g = mergeGeos(geos);

  // rubber contact pads on the inner face (separate geometry, merged later by caller if desired)
  const pads = [];
  const zIn = side * -0.72;
  for (const px of [16.9, 20.6, 23.3]) {
    for (const py of [-0.32, 0.38]) {
      const b = new THREE.BoxGeometry(2.5, 0.5, 0.24);
      b.translate(px, py, zIn);
      pads.push(b);
    }
  }
  return { truss: g, pads: mergeGeos(pads) };
}

/* --------------------------------------------------------------------------
 *  Deluge water arcs (single merged geometry, animated shader)
 * ------------------------------------------------------------------------ */
function buildWaterJets() {
  const rnd = rng(5150);
  const geos = [];
  const N = 14;
  for (let i = 0; i < N; i++) {
    const a = i / N * TAU + 0.12;
    const rStart = 19.0 + rnd() * 0.8;
    const rEnd = 8.4 + rnd() * 1.6;
    const h1 = 8.0 + rnd() * 4.0, h2 = 12.5 + rnd() * 4.5;
    const pt = (r, y) => V(Math.cos(a) * r, y, Math.sin(a) * r);
    const curve = new THREE.CatmullRomCurve3([
      pt(rStart, 0.8), pt(rStart - 1.5, h1 * 0.72), pt(lerp(rStart, rEnd, 0.48), h2),
      pt(lerp(rStart, rEnd, 0.82), h2 * 0.55), pt(rEnd, 2.2)
    ]);
    geos.push(new THREE.TubeGeometry(curve, 30, 0.15 + rnd() * 0.05, 6, false));
  }
  return mergeGeos(geos);
}

function buildWaterJetMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uLevel: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vW;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uLevel; uniform float uTime;
      varying vec2 vUv; varying vec3 vW;
      void main(){
        float along = vUv.x;
        float s1 = sin(along * 128.0 - uTime * 30.0 + vUv.y * 25.13);
        float s2 = sin(along * 47.0 - uTime * 12.0 + vUv.y * 12.57 + 1.7);
        float streak = smoothstep(0.15, 0.92, s1 * 0.55 + s2 * 0.45 + 0.35);
        float ends = smoothstep(0.0, 0.05, along) * (1.0 - smoothstep(0.82, 1.0, along));
        float alpha = uLevel * ends * (0.10 + 0.52 * streak);
        vec3 col = mix(vec3(0.55, 0.72, 0.95), vec3(0.94, 0.98, 1.0), streak);
        gl_FragColor = vec4(col * 1.25, alpha);
      }`
  });
}

/* --------------------------------------------------------------------------
 *  LaunchComplex — launch mount, tower, carriage, chopsticks, masts, deluge
 * ------------------------------------------------------------------------ */
export class LaunchComplex {
  constructor(mats) {
    this.mats = mats;
    this.root = new THREE.Group();
    this.root.name = 'LaunchComplex';

    this.deflectorMat = new THREE.MeshStandardMaterial({
      color: 0x1b1614, emissive: 0xff5a1a, emissiveIntensity: 0, roughness: 0.55, metalness: 0.4
    });

    this._buildMount();
    this._buildTower();
    this._buildArms();
    this._buildLightMasts();
    // lightning masts omitted to keep the silhouette clean
    this._buildDeluge();

    this.clampReleaseSmooth = 0;
    this.delugeLevel = 0;
  }

  /* --------------------------- launch mount --------------------------- */
  _buildMount() {
    const M = this.mats, R = this.root;

    // ring deck (extruded annulus) — top exactly at holdY (18.0)
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 15.6, 0, TAU, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, INNER_RING, 0, TAU, true);
    shape.holes.push(hole);
    const deckGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.7, bevelEnabled: false, curveSegments: 52, steps: 1 });
    deckGeo.rotateX(-Math.PI / 2);
    deckGeo.translate(0, 16.3, 0);
    mesh(deckGeo, M.towerSteel, { parent: R, cast: true, receive: true });

    // rims and hazard ring
    const rimOuter = mesh(new THREE.TorusGeometry(15.55, 0.22, 8, 72), M.steelRing, { parent: R });
    rimOuter.rotation.x = Math.PI / 2; rimOuter.position.y = 18.0;
    const rimInner = mesh(new THREE.TorusGeometry(INNER_RING + 0.04, 0.28, 10, 72), M.steelDark, { parent: R });
    rimInner.rotation.x = Math.PI / 2; rimInner.position.y = 17.98;
    const hazardRing = mesh(new THREE.TorusGeometry(INNER_RING + 0.42, 0.085, 6, 72), M.hazard, { parent: R });
    hazardRing.rotation.x = Math.PI / 2; hazardRing.position.y = 18.05;

    // radial ribs beneath deck
    const ribGeos = [];
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + 0.2;
      const b = new THREE.BoxGeometry(9.4, 0.46, 0.42);
      b.translate(10.8, 16.05, 0); b.rotateY(-a);
      ribGeos.push(b);
    }
    mesh(mergeGeos(ribGeos), M.armDark, { parent: R, cast: false, receive: true });

    // six legs + footings + cross braces
    const legGeos = [], braceGeos = [], footGeos = [];
    const legR = 13.4, legH = 16.3;
    const legPos = [];
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU + Math.PI / 6;
      const x = Math.cos(a) * legR, z = Math.sin(a) * legR;
      legPos.push([x, z]);
      const lg = new THREE.BoxGeometry(1.45, legH, 1.45); lg.translate(x, legH / 2, z); legGeos.push(lg);
      const ft = new THREE.BoxGeometry(3.0, 0.9, 3.0); ft.translate(x, 0.45, z); footGeos.push(ft);
    }
    for (let i = 0; i < 6; i++) {
      const [x1, z1] = legPos[i], [x2, z2] = legPos[(i + 1) % 6];
      braceGeos.push(barGeometry(V(x1, 1.2, z1), V(x2, 13.2, z2), 0.42, 0.42));
      braceGeos.push(barGeometry(V(x1, 13.2, z1), V(x2, 1.2, z2), 0.42, 0.42));
      braceGeos.push(barGeometry(V(x1, 9.2, z1), V(x2, 9.2, z2), 0.5, 0.5));
    }
    mesh(mergeGeos(legGeos), M.towerSteel, { parent: R, cast: true, receive: true });
    mesh(mergeGeos(braceGeos), M.armDark, { parent: R, cast: true });
    mesh(mergeGeos(footGeos), M.concrete, { parent: R, receive: true, cast: false });

    // deflector plate under the engines (visible through the opening)
    const defl = mesh(new THREE.CircleGeometry(6.0, 48), this.deflectorMat, { parent: R });
    defl.rotation.x = -Math.PI / 2; defl.position.y = 0.38;
    const deflRing = mesh(new THREE.TorusGeometry(5.98, 0.2, 8, 48), M.darkMetal, { parent: R });
    deflRing.rotation.x = Math.PI / 2; deflRing.position.y = 0.42;

    // hold-down clamps (6) around the engine opening
    this.clamps = [];
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU + Math.PI / 6 + Math.PI / 6;
      const g = new THREE.Group();
      g.position.set(Math.cos(a) * (INNER_RING + 0.25), 18.02, Math.sin(a) * (INNER_RING + 0.25));
      g.rotation.y = Math.PI / 2 - a;
      R.add(g);
      const hinge = mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.5, 12), M.towerLight, { parent: g });
      hinge.rotation.z = Math.PI / 2; hinge.position.y = 0.12;
      const armB = mesh(new THREE.BoxGeometry(1.0, 0.34, 1.85), M.armDark, { parent: g, cast: true });
      armB.position.set(0, 0.16, -0.92);
      const tip = mesh(new THREE.BoxGeometry(1.12, 0.46, 0.42), M.hazard, { parent: g, cast: true });
      tip.position.set(0, 0.16, -1.72);
      this.clamps.push(g);
    }

    // access ramp on the rear side
    const ramp = mesh(new THREE.BoxGeometry(11.5, 0.36, 2.5), M.towerSteel, { parent: R, cast: true });
    ramp.position.set(-17.5, 8.2, 7.6); ramp.rotation.z = 0.93; ramp.rotation.y = 0.42;
  }

  /* ------------------------------- tower ------------------------------ */
  _buildTower() {
    const M = this.mats;
    const tower = group(this.root, MISSION.towerX, 0, 0, 'Tower');
    this.tower = tower;
    const H = MISSION.towerHeight, half = 4.2, levels = 24, bay = H / levels;

    // --- lattice mast ---
    const lat = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      lat.push(barGeometry(V(sx * half, 0, sz * half), V(sx * half, H, sz * half), 0.62, 0.62));
    }
    for (let l = 1; l <= levels; l++) {
      const y = l * bay;
      for (const s of [-1, 1]) {
        lat.push(barGeometry(V(-half, y, s * half), V(half, y, s * half), 0.26, 0.3));
        lat.push(barGeometry(V(s * half, y, -half), V(s * half, y, half), 0.26, 0.3));
      }
    }
    for (let l = 0; l < levels; l++) {
      const y0 = l * bay, y1 = (l + 1) * bay;
      const flip = l % 2 === 0;
      for (const s of [-1, 1]) {
        // faces z = ±half
        lat.push(barGeometry(V(-half, flip ? y0 : y1, s * half), V(half, flip ? y1 : y0, s * half), 0.2, 0.24));
        lat.push(barGeometry(V(-half, flip ? y1 : y0, s * half), V(half, flip ? y0 : y1, s * half), 0.2, 0.24));
        // faces x = ±half
        lat.push(barGeometry(V(s * half, flip ? y0 : y1, -half), V(s * half, flip ? y1 : y0, half), 0.2, 0.24));
        lat.push(barGeometry(V(s * half, flip ? y1 : y0, -half), V(s * half, flip ? y0 : y1, half), 0.2, 0.24));
      }
    }
    mesh(mergeGeos(lat), M.towerSteel, { parent: tower, cast: true });

    // elevator shaft & pipes inside the mast
    const shaft = mesh(new THREE.BoxGeometry(2.3, H - 2, 2.3), M.towerDark, { parent: tower, cast: true });
    shaft.position.set(-2.5, H / 2, -1.6);
    const pipe = mesh(new THREE.CylinderGeometry(0.2, 0.2, H - 4, 8), M.towerLight, { parent: tower });
    pipe.position.set(-3.7, H / 2, 3.3);

    // guide rails on the rocket-facing face
    for (const sz of [-3.35, 3.35]) {
      const rail = mesh(new THREE.BoxGeometry(0.34, 84, 0.46), M.towerLight, { parent: tower, cast: true });
      rail.position.set(half + 0.34, 88, sz);
    }

    // top platform, mast, antenna, beacons
    const topDeck = mesh(new THREE.BoxGeometry(9.6, 0.46, 9.6), M.towerDark, { parent: tower, cast: true });
    topDeck.position.y = H + 0.25;
    for (let i = 0; i < 4; i++) {
      const s = i < 2 ? -1 : 1, ax = i % 2 === 0 ? 'x' : 'z';
      const rail = mesh(new THREE.BoxGeometry(ax === 'x' ? 9.2 : 0.12, 1.05, ax === 'x' ? 0.12 : 9.2), M.towerLight, { parent: tower });
      rail.position.set(ax === 'x' ? 0 : s * 4.5, H + 1.0, ax === 'x' ? s * 4.5 : 0);
    }
    const mast = mesh(new THREE.CylinderGeometry(0.14, 0.24, 13, 10), M.towerLight, { parent: tower });
    mast.position.y = H + 7;
    const cross1 = mesh(new THREE.BoxGeometry(3.6, 0.12, 0.12), M.towerLight, { parent: tower }); cross1.position.y = H + 9.5;
    const cross2 = mesh(new THREE.BoxGeometry(2.2, 0.1, 0.1), M.towerLight, { parent: tower }); cross2.position.y = H + 11.2;

    this.beacons = [];
    const beaconGeo = new THREE.SphereGeometry(0.2, 10, 8);
    for (const [x, y, z, sc] of [[0, H + 13.7, 0, 1.4], [0, H + 1.3, 4.5, 1.2], [0, H + 1.3, -4.5, 1.2], [4.2, 118, 4.2, 1], [4.2, 64, 4.2, 1]]) {
      const b = mesh(beaconGeo, M.beaconRed, { parent: tower });
      b.position.set(x, y, z); b.scale.setScalar(sc);
      this.beacons.push(b);
    }

    // floodlight banks on the tower face
    for (const y of [118, 64, 104]) {
      const frame = mesh(new THREE.BoxGeometry(0.3, 1.0, 3.0), M.armDark, { parent: tower });
      frame.position.set(half + 0.62, y, 0);
      for (let k = 0; k < 3; k++) {
        const b = mesh(new THREE.BoxGeometry(0.16, 0.46, 0.62), M.bulbWhite, { parent: tower });
        b.position.set(half + 0.82, y, -0.95 + k * 0.95);
      }
    }
  }

  /* --------------------------- carriage + arms ------------------------ */
  _buildArms() {
    const M = this.mats, tower = this.tower;

    const carriage = new THREE.Group();
    carriage.position.set(4.78, 84, 0);
    tower.add(carriage);
    this.carriage = carriage;

    // carriage frame
    const cg = [];
    const body = new THREE.BoxGeometry(1.5, 1.25, 13.2); body.translate(0.15, 0, 0); cg.push(body);
    for (const sz of [-3.35, 3.35]) {
      const shoe = new THREE.BoxGeometry(0.9, 2.4, 1.0); shoe.translate(-0.25, 0, sz); cg.push(shoe);
    }
    for (const sz of [-5.2, 5.2]) {
      const cheek = new THREE.BoxGeometry(1.9, 2.1, 0.9); cheek.translate(0.45, 0, sz); cg.push(cheek);
    }
    // top winch boxes
    for (const sz of [-2.2, 2.2]) {
      const w = new THREE.BoxGeometry(1.2, 0.8, 1.5); w.translate(0.4, 1.0, sz); cg.push(w);
    }
    mesh(mergeGeos(cg), M.armSteel, { parent: carriage, cast: true });
    // hinge pins
    for (const sz of [-5.2, 5.2]) {
      const pin = mesh(new THREE.CylinderGeometry(0.58, 0.58, 2.6, 16), M.towerLight, { parent: carriage });
      pin.position.set(0.55, 0, sz);
    }

    // arms
    const right = buildArmGeometry(+1), left = buildArmGeometry(-1);
    const armR = new THREE.Group(); armR.position.set(0.55, 0, 5.2); carriage.add(armR);
    const armL = new THREE.Group(); armL.position.set(0.55, 0, -5.2); carriage.add(armL);
    mesh(right.truss, M.armSteel, { parent: armR, cast: true });
    mesh(left.truss, M.armSteel, { parent: armL, cast: true });
    mesh(right.pads, M.rubber, { parent: armR, cast: false });
    mesh(left.pads, M.rubber, { parent: armL, cast: false });
    // hazard tips
    const tipGeo = new THREE.BoxGeometry(1.26, 2.62, 1.84);
    for (const arm of [armR, armL]) {
      const tip = mesh(tipGeo, M.hazard, { parent: arm, cast: true });
      tip.position.set(26.3, 0.1, 0);
    }
    // arm end rollers / clamps
    for (const [arm, side] of [[armR, 1], [armL, -1]]) {
      for (const px of [16.9, 20.6, 23.3]) {
        const roll = mesh(new THREE.CylinderGeometry(0.26, 0.26, 2.7, 12), M.steelDark, { parent: arm });
        roll.rotation.x = Math.PI / 2; roll.position.set(px, 0.03, side * -1.0);
      }
    }
    this.armR = armR; this.armL = armL;
  }

  /* --------------------------- light masts ---------------------------- */
  _buildLightMasts() {
    const M = this.mats;
    const spots = [[-42, 32], [36, 48], [52, -26], [-14, -48], [-52, -12]];
    const poleGeos = [], headGeos = [];
    for (const [x, z] of spots) {
      const pole = new THREE.CylinderGeometry(0.24, 0.4, 25, 10);
      pole.translate(x, 12.5, z); poleGeos.push(pole);
      const base = new THREE.BoxGeometry(1.6, 0.7, 1.6); base.translate(x, 0.35, z); headGeos.push(base);
      const head = new THREE.BoxGeometry(3.0, 0.55, 0.7);
      head.translate(x, 25.0, z);
      headGeos.push(head);
    }
    mesh(mergeGeos(poleGeos), M.towerSteel, { parent: this.root, cast: true });
    mesh(mergeGeos(headGeos), M.armDark, { parent: this.root, cast: false });

    // lamp faces + beacon
    this.mastBulbs = [];
    const bulbGeo = new THREE.BoxGeometry(0.62, 0.34, 0.14);
    const beaconGeo = new THREE.SphereGeometry(0.17, 10, 8);
    for (const [x, z] of spots) {
      const yaw = Math.atan2(-z, -x); // face the pad centre
      for (let k = -1; k <= 1; k++) {
        const b = mesh(bulbGeo, M.bulbWhite, { parent: this.root });
        const off = k * 0.92;
        b.position.set(x + Math.cos(yaw) * off, 25.0, z + Math.sin(yaw) * off + 0.0);
        // shift along the tangent (perpendicular to yaw) and push slightly toward pad
        const tx = -Math.sin(yaw), tz = Math.cos(yaw);
        b.position.set(x + tx * off + (-x) * 0.012 / Math.hypot(x, z) * 0, 25.0, z + tz * off);
        b.lookAt(0, 60, 0);
        this.mastBulbs.push(b);
      }
      const bc = mesh(beaconGeo, M.beaconRed, { parent: this.root });
      bc.position.set(x, 26.2, z);
      this.mastBulbs.push(bc);
    }
    this.mastPositions = spots;
  }

  /* ------------------------- lightning masts -------------------------- */
  _buildLightningMasts() {
    const M = this.mats;
    const defs = [[74, 52, 96], [-76, 46, 92], [6, -88, 100]];
    const geos = [];
    for (const [x, z, h] of defs) {
      geos.push(barGeometry(V(x, 0, z), V(x, h, z), 0.5, 0.5));
      for (const y of [22, 44, 66, 86]) {
        geos.push(barGeometry(V(x - 1.6, y, z), V(x + 1.6, y, z), 0.16, 0.16));
        geos.push(barGeometry(V(x, y, z - 1.6), V(x, y, z + 1.6), 0.16, 0.16));
      }
      geos.push(barGeometry(V(x - 0.5, h, z), V(x, h + 12, z), 0.14, 0.14));
    }
    mesh(mergeGeos(geos), M.towerDark, { parent: this.root, cast: true });
    this.lightningBeacons = [];
    for (const [x, z, h] of defs) {
      const b = mesh(new THREE.SphereGeometry(0.26, 8, 6), M.beaconRed, { parent: this.root });
      b.position.set(x, h + 12, z);
      this.lightningBeacons.push(b);
    }
  }

  /* ------------------------------ deluge ------------------------------ */
  _buildDeluge() {
    const M = this.mats, R = this.root;
    // big ring main + risers
    const ring = mesh(new THREE.TorusGeometry(19.2, 0.32, 10, 72), M.towerLight, { parent: R, cast: true });
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.85;
    const geos = [];
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + 0.2;
      const x = Math.cos(a) * 19.2, z = Math.sin(a) * 19.2;
      const riser = new THREE.CylinderGeometry(0.24, 0.3, 1.0, 8); riser.translate(x, 1.2, z); geos.push(riser);
      // nozzle pointing up / inward
      const noz = new THREE.CylinderGeometry(0.16, 0.2, 0.9, 8);
      noz.translate(x * 0.97, 1.9, z * 0.97); noz.rotateZ(0.22); geos.push(noz);
    }
    // feed pipes from the tank farm (+X side)
    for (const off of [-0.9, 0.9]) {
      const p = new THREE.CylinderGeometry(0.34, 0.34, 42, 10);
      p.rotateZ(Math.PI / 2); p.translate(38, 0.8, 20 + off); geos.push(p);
    }
    mesh(mergeGeos(geos), M.towerLight, { parent: R, cast: true });

    this.waterJetMat = buildWaterJetMaterial();
    this.waterJets = new THREE.Mesh(buildWaterJets(), this.waterJetMat);
    this.waterJets.frustumCulled = false;
    R.add(this.waterJets);
  }

  /* ------------------------------ update ------------------------------ */
  update({ openL, openR, carriageY, deluge, simT, clampRelease, engineGlow, realT }) {
    this.carriage.position.y = carriageY;
    this.armL.rotation.y = openL * MAX_ARM_ANGLE;
    this.armR.rotation.y = -openR * MAX_ARM_ANGLE;

    // hold-down clamps swing down right at liftoff
    const cr = clamp(clampRelease, 0, 1);
    for (const c of this.clamps) c.rotation.x = -cr * 1.08;

    // deluge water arcs
    this.waterJetMat.uniforms.uLevel.value = deluge;
    this.waterJetMat.uniforms.uTime.value = simT;
    this.waterJets.visible = deluge > 0.004;

    // deflector glows when engines fire above it
    this.deflectorMat.emissiveIntensity = engineGlow * (1.4 + 0.4 * Math.sin(realT * 37));

    // blinking aviation beacons
    const blink = (Math.sin(realT * 2.4) > 0.2) ? 1 : 0.08;
    const mats = this.mats;
    mats.beaconRed.emissiveIntensity = 3.3 * (0.25 + 0.75 * blink);
  }

  getArmWorldTipY() { return this.carriage.position.y; }
}
