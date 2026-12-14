import * as THREE from '../../vendor/three.module.js';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** A box bar between two points (geometry in world/local coordinates). */
export function barGeometry(a, b, w, d = w) {
  const dir = V().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(w, len, d);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize());
  const m = new THREE.Matrix4().compose(V().addVectors(a, b).multiplyScalar(0.5), q, V(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

/** Merge an array of BufferGeometries (must share attribute layout). */
export function mergeGeos(geos) {
  const clean = geos.filter(Boolean);
  if (!clean.length) return new THREE.BufferGeometry();
  const merged = mergeGeometries(clean, false);
  clean.forEach(g => g.dispose());
  return merged;
}

/** Apply a transformation to a geometry and return it. */
export function xform(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(V(x, y, z), q, V(sx, sy, sz));
  geo.applyMatrix4(m);
  return geo;
}

export function mesh(geo, mat, opt = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = opt.cast ?? false;
  m.receiveShadow = opt.receive ?? false;
  if (opt.pos) m.position.set(opt.pos[0], opt.pos[1], opt.pos[2]);
  if (opt.rot) m.rotation.set(opt.rot[0], opt.rot[1], opt.rot[2]);
  if (opt.scale) m.scale.set(opt.scale[0], opt.scale[1], opt.scale[2]);
  if (opt.parent) opt.parent.add(m);
  if (opt.name) m.name = opt.name;
  return m;
}

export function group(parent, x = 0, y = 0, z = 0, name) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (name) g.name = name;
  if (parent) parent.add(g);
  return g;
}

/** lathe profile helper: points as [radius, y] pairs */
export function lathe(points, segments = 48, phiStart = 0, phiLength = TAU) {
  return new THREE.LatheGeometry(points.map(p => new THREE.Vector2(p[0], p[1])), segments, phiStart, phiLength);
}

/** Deterministic pseudo-random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
