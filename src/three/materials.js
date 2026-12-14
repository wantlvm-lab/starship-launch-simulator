import * as THREE from '../../vendor/three.module.js';
import { rng, TAU } from './geometry.js';

function canvasTexture(w, h, draw, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = aniso;
  if (repeat) tex.repeat.set(repeat[0], repeat[1]);
  return tex;
}

/* --------------------------------------------------------------------------
 *  Procedural textures
 * ------------------------------------------------------------------------ */
export function createTextures(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // ---- stainless steel with weld rings & brushed streaks -----------------
  const steel = canvasTexture(1024, 1024, (g, W, H) => {
    const rnd = rng(1337);
    const base = g.createLinearGradient(0, 0, W, 0);
    base.addColorStop(0, '#b6bac2'); base.addColorStop(0.35, '#c6c9d0');
    base.addColorStop(0.7, '#b9bdc6'); base.addColorStop(1, '#b2b6bf');
    g.fillStyle = base; g.fillRect(0, 0, W, H);

    // large soft tonal patches (heat / rolling variation)
    for (let i = 0; i < 22; i++) {
      const x = rnd() * W, y = rnd() * H, r = 90 + rnd() * 220;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const light = rnd() > 0.5;
      gr.addColorStop(0, light ? 'rgba(255,255,255,.07)' : 'rgba(30,36,48,.07)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // vertical brushed streaks
    for (let i = 0; i < 900; i++) {
      const x = rnd() * W, y0 = rnd() * H, len = 40 + rnd() * 420;
      const light = rnd() > 0.5;
      g.strokeStyle = light ? `rgba(255,255,255,${(0.025 + rnd() * 0.05).toFixed(3)})` : `rgba(40,46,58,${(0.025 + rnd() * 0.05).toFixed(3)})`;
      g.lineWidth = 0.6 + rnd() * 1.2;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + (rnd() - 0.5) * 3, y0 + len); g.stroke();
    }
    // ring welds (constant y = barrel rings)
    const rings = 36, rh = H / rings;
    for (let i = 0; i < rings; i++) {
      const y = i * rh + 0.5;
      g.fillStyle = 'rgba(36,42,56,.16)'; g.fillRect(0, y - 3, W, 6);
      g.fillStyle = 'rgba(38,44,58,.5)'; g.fillRect(0, y, W, 2.2);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, y + 2.2, W, 1.2);
      // staggered vertical panel seams inside each ring band
      const seams = 1 + Math.floor(rnd() * 3);
      for (let s = 0; s < seams; s++) {
        const x = rnd() * W;
        g.fillStyle = 'rgba(40,46,60,.32)'; g.fillRect(x, y + 3, 1.6, rh - 4);
        g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 1.6, y + 3, 1, rh - 4);
      }
      // subtle horizontal band shading on some rings
      if (rnd() > 0.55) {
        g.fillStyle = `rgba(255,255,255,${(0.02 + rnd() * 0.04).toFixed(3)})`;
        g.fillRect(0, y + 3, W, rh - 4);
      }
    }
  }, { aniso });

  // clones for different barrel lengths (fewer rings on the ship / nose)
  const steelShip = steel.clone(); steelShip.needsUpdate = true; steelShip.repeat.set(1, 0.46); steelShip.offset.y = 0.12;
  const steelNose = steel.clone(); steelNose.needsUpdate = true; steelNose.repeat.set(1, 0.28); steelNose.offset.y = 0.3;

  // ---- hex heat-shield tiles ---------------------------------------------
  const tile = canvasTexture(512, 512, (g, W, H) => {
    g.fillStyle = '#101216'; g.fillRect(0, 0, W, H);
    const r = 15, dx = r * 1.5, dy = Math.sqrt(3) * r;
    const shades = ['#121419', '#0e1014', '#15181d', '#0d0f13'];
    const rnd = rng(77);
    for (let row = -1; row < H / dy + 2; row++) {
      for (let col = -1; col < W / dx + 2; col++) {
        const cx = col * dx;
        const cy = row * dy + (col & 1 ? dy * 0.5 : 0);
        g.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = Math.PI / 3 * k + Math.PI / 6;
          const px = cx + Math.cos(a) * (r - 1), py = cy + Math.sin(a) * (r - 1);
          if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.closePath();
        g.fillStyle = shades[Math.floor(rnd() * shades.length)];
        g.fill();
        g.strokeStyle = 'rgba(64,70,82,.6)'; g.lineWidth = 1.3; g.stroke();
        if (rnd() > 0.72) {
          g.strokeStyle = 'rgba(120,130,150,.16)'; g.lineWidth = 1;
          g.beginPath(); g.moveTo(cx - r * 0.5, cy - r * 0.2); g.lineTo(cx + r * 0.2, cy - r * 0.7); g.stroke();
        }
      }
    }
  }, { aniso });
  tile.repeat.set(5, 12);

  // ---- concrete apron ------------------------------------------------------
  const concrete = canvasTexture(1024, 1024, (g, W, H) => {
    const rnd = rng(4242);
    g.fillStyle = '#8f939a'; g.fillRect(0, 0, W, H);
    const slabs = 10, sw = W / slabs, sh = H / slabs;
    for (let iy = 0; iy < slabs; iy++) {
      for (let ix = 0; ix < slabs; ix++) {
        const v = 132 + Math.floor(rnd() * 28);
        g.fillStyle = `rgba(${v},${v + 2},${v + 6},.34)`;
        g.fillRect(ix * sw, iy * sh, sw, sh);
      }
    }
    // speckle noise
    for (let i = 0; i < 9000; i++) {
      const x = rnd() * W, y = rnd() * H, a = rnd() * 0.08;
      g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(20,22,28,${a})`;
      g.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    // slab joints
    for (let i = 0; i <= slabs; i++) {
      const p = i * sw;
      g.fillStyle = 'rgba(46,49,56,.7)'; g.fillRect(p - 1.5, 0, 3, H); g.fillRect(0, p - 1.5, W, 3);
      g.fillStyle = 'rgba(230,235,245,.14)'; g.fillRect(p + 1.5, 0, 1, H); g.fillRect(0, p + 1.5, W, 1);
    }
    // stains
    for (let i = 0; i < 60; i++) {
      const x = rnd() * W, y = rnd() * H, r = 20 + rnd() * 110;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rnd() > 0.5 ? 'rgba(32,30,30,.14)' : 'rgba(220,220,226,.09)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // blast scorch at the centre (under the launch mount)
    const scorch = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 260);
    scorch.addColorStop(0, 'rgba(18,15,14,.8)'); scorch.addColorStop(0.45, 'rgba(24,20,18,.5)');
    scorch.addColorStop(0.75, 'rgba(30,26,24,.2)'); scorch.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = scorch; g.fillRect(0, 0, W, H);
    // faint radial blast streaks
    for (let i = 0; i < 60; i++) {
      const a = rnd() * TAU, r0 = 70 + rnd() * 40, r1 = 190 + rnd() * 180;
      g.strokeStyle = `rgba(22,17,14,${(0.08 + rnd() * 0.12).toFixed(3)})`;
      g.lineWidth = 2 + rnd() * 7;
      g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0);
      g.lineTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1); g.stroke();
    }
    // painted safety ring (outer edge)
    g.strokeStyle = 'rgba(214,178,64,.8)'; g.lineWidth = 7;
    g.strokeRect(24, 24, W - 48, H - 48);
    g.strokeStyle = 'rgba(20,22,26,.8)'; g.lineWidth = 7;
    g.setLineDash([26, 26]); g.strokeRect(38, 38, W - 76, H - 76); g.setLineDash([]);
  }, { aniso });

  // ---- coastal scrub terrain ----------------------------------------------
  const terrain = canvasTexture(512, 512, (g, W, H) => {
    const rnd = rng(9001);
    g.fillStyle = '#5c5a3d'; g.fillRect(0, 0, W, H);
    const cols = ['#66603f', '#4f5236', '#726a48', '#575c3f', '#7e7450', '#474b33', '#69603e'];
    for (let i = 0; i < 520; i++) {
      const x = rnd() * W, y = rnd() * H, r = 8 + rnd() * 46;
      const c = cols[Math.floor(rnd() * cols.length)];
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, c + 'cc'); gr.addColorStop(0.7, c + '55'); gr.addColorStop(1, c + '00');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    for (let i = 0; i < 3500; i++) {
      g.fillStyle = `rgba(${rnd() > 0.5 ? '220,210,170' : '20,22,14'},${(0.03 + rnd() * 0.05).toFixed(3)})`;
      g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  }, { aniso });
  terrain.repeat.set(16, 16);

  return { steel, steelShip, steelNose, tile, concrete, terrain, aniso };
}

/* --------------------------------------------------------------------------
 *  Materials
 * ------------------------------------------------------------------------ */
export function createMaterials(tex) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const M = {};

  M.steel = std({ map: tex.steel, color: 0xe4e8ef, metalness: 0.95, roughness: 0.46, envMapIntensity: 0.95 });
  M.steelShip = std({ map: tex.steelShip, color: 0xe4e8ef, metalness: 0.95, roughness: 0.45, envMapIntensity: 0.95 });
  M.steelNose = std({ map: tex.steelNose, color: 0xe4e8ef, metalness: 0.95, roughness: 0.45, envMapIntensity: 0.95 });
  M.steelRing = std({ color: 0xc9ced8, metalness: 1.0, roughness: 0.36, envMapIntensity: 1.05 });
  M.steelDark = std({ color: 0x4b515e, metalness: 0.9, roughness: 0.4, envMapIntensity: 0.9 });
  M.titanium = std({ color: 0x4b4f59, metalness: 0.9, roughness: 0.42, envMapIntensity: 0.9 });
  M.bell = std({ color: 0x878d99, metalness: 0.95, roughness: 0.42, envMapIntensity: 0.9, side: THREE.DoubleSide });
  M.rvac = std({ color: 0x9a9189, metalness: 0.95, roughness: 0.42, envMapIntensity: 0.9, side: THREE.DoubleSide });
  M.bellInnerGlow = std({ color: 0x241a16, emissive: 0xff7b2a, emissiveIntensity: 0.0, metalness: 0.6, roughness: 0.4 });
  M.tile = std({ map: tex.tile, color: 0xffffff, metalness: 0.25, roughness: 0.58, envMapIntensity: 0.45 });
  M.flapSteel = std({ color: 0xc2c7d1, metalness: 0.82, roughness: 0.38, envMapIntensity: 1.0 });
  M.hotRing = std({ color: 0x3c414c, metalness: 0.92, roughness: 0.36, envMapIntensity: 0.8 });
  M.hotVent = std({ color: 0x2a1a15, emissive: 0xff6a1e, emissiveIntensity: 0, roughness: 0.5, metalness: 0.3 });
  M.hazard = std({ color: 0xe6b428, metalness: 0.3, roughness: 0.55, envMapIntensity: 0.5 });

  M.towerSteel = std({ color: 0x5a6272, metalness: 0.55, roughness: 0.47, envMapIntensity: 0.65 });
  M.towerDark = std({ color: 0x2e3542, metalness: 0.6, roughness: 0.5, envMapIntensity: 0.6 });
  M.towerLight = std({ color: 0x8c93a0, metalness: 0.45, roughness: 0.5, envMapIntensity: 0.6 });
  M.armSteel = std({ color: 0x646c7c, metalness: 0.62, roughness: 0.4, envMapIntensity: 0.75 });
  M.armDark = std({ color: 0x232a35, metalness: 0.7, roughness: 0.42, envMapIntensity: 0.65 });
  M.whitePaint = std({ color: 0xdde1e6, metalness: 0.15, roughness: 0.5, envMapIntensity: 0.5 });
  M.tankWhite = std({ color: 0xd8dce3, metalness: 0.25, roughness: 0.38, envMapIntensity: 0.8 });
  M.tankBlue = std({ color: 0x2c6f95, metalness: 0.2, roughness: 0.5, envMapIntensity: 0.5 });
  M.roofDark = std({ color: 0x333944, metalness: 0.3, roughness: 0.7 });
  M.asphalt = std({ color: 0x2a2d35, metalness: 0.0, roughness: 0.92 });

  M.concrete = std({ map: tex.concrete, color: 0xffffff, metalness: 0.0, roughness: 0.9, envMapIntensity: 0.25 });
  M.terrain = std({ map: tex.terrain, color: 0xffffff, metalness: 0.0, roughness: 1.0, envMapIntensity: 0.2 });
  M.sand = std({ color: 0x6a674d, roughness: 1.0, metalness: 0 });
  M.darkMetal = std({ color: 0x1f242c, metalness: 0.7, roughness: 0.45, envMapIntensity: 0.6 });
  M.rubber = std({ color: 0x15171b, metalness: 0.1, roughness: 0.85 });

  M.lampCage = std({ color: 0xc8d2dc, metalness: 0.8, roughness: 0.3 });
  M.bulbWhite = std({ color: 0xf2f8ff, emissive: 0xdcecff, emissiveIntensity: 4.2, roughness: 0.3 });
  M.bulbWarm = std({ color: 0xffe6c2, emissive: 0xffb45c, emissiveIntensity: 3.6, roughness: 0.3 });
  M.beaconRed = std({ color: 0xff3b30, emissive: 0xff1a12, emissiveIntensity: 4.0, roughness: 0.3 });
  M.windowGlow = std({ color: 0xffd9a0, emissive: 0xffb45c, emissiveIntensity: 1.6, roughness: 0.4 });

  return M;
}
