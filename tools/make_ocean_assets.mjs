/**
 * Offline generator for the seamless ocean maps used by the local sea shader.
 * The maps are pre-filtered (mipmapped in WebGL) so the ocean never aliases /
 * shimmers when the camera moves.  Wave field = sum of periodic directional
 * sinusoids with a Pierson-Moskowitz-like spectrum (integer wave numbers →
 * perfectly seamless tiles).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function writePng(file, W, H, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
  fs.writeFileSync(file, png);
}

let seed = 20241214;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }

// Periodic directional wave spectrum. kx, ky are integer cycles per tile.
const waves = [];
function addBand(nMin, nMax, amp, spread, dirBias) {
  for (let n = nMin; n <= nMax; n++) {
    for (let j = 0; j < 5; j++) {
      const ang = dirBias + (rnd() - 0.5) * spread;
      const kx = Math.round(n * Math.cos(ang)) || 1;
      const ky = Math.round(n * Math.sin(ang) * 0.85);
      if (kx === 0 && ky === 0) continue;
      const kk = Math.hypot(kx, ky);
      const a = amp * Math.pow(kk, -1.35) * (0.65 + rnd() * 0.7);
      waves.push({ kx, ky, a, ph: rnd() * Math.PI * 2 });
    }
  }
}
// long swell mostly along +U, wind chop crossed, fine ripples
addBand(1, 5, 1.0, 1.1, 0.20);
addBand(6, 22, 0.42, 2.0, -0.55);
addBand(23, 64, 0.17, 3.0, 0.95);

function height(u, v, maxK = 999) {
  let h = 0;
  for (const w of waves) {
    if (Math.abs(w.kx) > maxK || Math.abs(w.ky) > maxK) continue;
    h += w.a * Math.sin(2 * Math.PI * (w.kx * u + w.ky * v) + w.ph);
  }
  return h;
}

/* ---------------- normal map (1024, seamless) ---------------- */
{
  const N = 1024, data = Buffer.alloc(N * N * 3);
  // sample height on grid (periodic) via direct sum; 1024^2 * ~250 waves is OK (~1-2 s)
  const h = new Float32Array(N * N);
  let hmin = 1e9, hmax = -1e9;
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const val = height(x / N, v);
      h[y * N + x] = val;
      if (val < hmin) hmin = val; if (val > hmax) hmax = val;
    }
  }
  // slopes from central differences (per tile); normalise so the RMS gradient is ~0.30
  const dx = new Float32Array(N * N), dy = new Float32Array(N * N);
  let ss = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const xm = (x + N - 1) % N, xp = (x + 1) % N, ym = (y + N - 1) % N, yp = (y + 1) % N;
      const i = y * N + x;
      dx[i] = (h[y * N + xp] - h[y * N + xm]) * 0.5;
      dy[i] = (h[yp * N + x] - h[ym * N + x]) * 0.5;
      ss += dx[i] * dx[i] + dy[i] * dy[i];
    }
  }
  const slopeScale = 0.30 / Math.sqrt(ss / (N * N));
  for (let i = 0; i < N * N; i++) {
    // note: v increases downward in texture rows; the sea shader maps V to world Z
    let nx = -dx[i] * slopeScale, ny = -dy[i] * slopeScale, nz = 1;
    const mag = Math.min(2.2, Math.hypot(nx, ny));
    if (mag > 0.001) { const k = Math.tanh(mag * 0.9) / mag; nx *= k; ny *= k; }
    nz = Math.sqrt(Math.max(0.05, 1 - Math.min(0.92, nx * nx + ny * ny)));
    const il = 1 / Math.hypot(nx, ny, nz);
    nx *= il; ny *= il; nz *= il;
    const o = i * 3;
    data[o] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
    data[o + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
    data[o + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
  }
  const out = path.join(root, 'vendor', 'ocean', 'ocean_normal.png');
  writePng(out, N, N, data);
  console.log('wrote', path.relative(root, out), 'waves', waves.length, 'height range', hmin.toFixed(2), hmax.toFixed(2));
}

/* ---------------- detail map (512, seamless): R height, G crest, B swell ---------------- */
{
  const N = 512, data = Buffer.alloc(N * N * 3);
  const h = new Float32Array(N * N);
  let hmin = 1e9, hmax = -1e9;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const val = height(x / N, y / N, 26);
    h[y * N + x] = val; if (val < hmin) hmin = val; if (val > hmax) hmax = val;
  }
  for (let i = 0; i < N * N; i++) {
    const u = (h[i] - hmin) / (hmax - hmin);
    const crest = Math.max(0, Math.min(1, (u - 0.72) / 0.26));
    const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * (h[i] * 0.35));
    const o = i * 3;
    data[o] = Math.round(u * 255);
    data[o + 1] = Math.round(crest * crest * 255);
    data[o + 2] = Math.round(swell * 255);
  }
  const out = path.join(root, 'vendor', 'ocean', 'ocean_detail.png');
  writePng(out, N, N, data);
  console.log('wrote', path.relative(root, out), 'range', hmin.toFixed(2), hmax.toFixed(2));
}

/* ---------------- foam map (512, seamless): R patches, G streaks, B bubbles ---------------- */
{
  // Periodic 2D value noise (integer tile period per octave → perfectly seamless).
  const hash = (ix, iy, seed) => {
    let h = Math.imul(ix & 1023, 374761393) ^ Math.imul(iy & 1023, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const wrap = (a, p) => ((a % p) + p) % p;
  const vnoise = (x, y, period, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    const x0 = wrap(xi, period), x1 = wrap(xi + 1, period);
    const y0 = wrap(yi, period), y1 = wrap(yi + 1, period);
    const a = hash(x0, y0, seed), b = hash(x1, y0, seed);
    const c = hash(x0, y1, seed), d = hash(x1, y1, seed);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
  };
  const fbm = (u, v, period, octaves, seed) => {
    let sum = 0, amp = 0.5, norm = 0, p = period;
    for (let o = 0; o < octaves; o++) {
      sum += amp * vnoise(u * p, v * p, p, seed + o * 17);
      norm += amp;
      amp *= 0.5;
      p *= 2;
    }
    return sum / norm;
  };
  const smooth = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const N = 512, data = Buffer.alloc(N * N * 3);
  for (let i = 0; i < N * N; i++) {
    const u = (i % N) / N, v = ((i / N) | 0) / N;
    // R: broad foam streaks / patches
    const patch = fbm(u, v, 4, 4, 91);
    const patchMask = smooth(0.50, 0.78, patch);
    // G: elongated wash streaks (stretched coordinates, still periodic)
    const streak = fbm(u, v * 3.0, 6, 4, 131);
    const streakMask = smooth(0.46, 0.80, streak);
    // B: fine bubble detail
    const bubble = fbm(u, v, 18, 3, 173);
    const bubbleMask = smooth(0.42, 0.82, bubble);
    const o = i * 3;
    data[o] = Math.round(patchMask * 255);
    data[o + 1] = Math.round(streakMask * 255);
    data[o + 2] = Math.round(bubbleMask * 255);
  }
  const out = path.join(root, 'vendor', 'ocean', 'ocean_foam.png');
  writePng(out, N, N, data);
  console.log('wrote', path.relative(root, out));
}
