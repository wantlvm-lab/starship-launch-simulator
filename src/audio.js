/**
 * Procedural mission audio (no external assets, WebAudio synthesis).
 *
 * Layers:
 *  - booster rumble : looping pink/brown noise → low-pass filter
 *  - ship engines   : band-passed noise
 *  - deluge / steam : high-passed noise bed
 *  - RCS / flip hiss: gated high noise when the booster flips
 *
 * All gains follow the deterministic view state, so pausing / scrubbing /
 * reversing changes the sound consistently. Audio is opt-in (button click) to
 * respect browser autoplay policies.
 */
export class SimAudio {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.nodes = null;
    this._lastUpdate = 0;
  }

  _makeNoiseBuffer(ctx, seconds = 2.5, tint = 1) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // one-pole low-pass for a softer pink-ish spectrum
      last = last * (0.96 + 0.02 * tint) + white * (0.06 - 0.02 * tint);
      d[i] = last * 3.2;
    }
    return buf;
  }

  _build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('WebAudio not supported');
    const ctx = this.ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const src = (buf) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start();
      return s;
    };

    // booster rumble
    const bSrc = src(this._makeNoiseBuffer(ctx, 3.0, 0.0));
    const bFilt = ctx.createBiquadFilter();
    bFilt.type = 'lowpass'; bFilt.frequency.value = 140; bFilt.Q.value = 0.7;
    const bGain = ctx.createGain(); bGain.gain.value = 0;
    bSrc.connect(bFilt).connect(bGain).connect(master);

    // sub-bass body (adds weight near the pad)
    const sub = ctx.createOscillator();
    sub.type = 'sine'; sub.frequency.value = 46;
    const subGain = ctx.createGain(); subGain.gain.value = 0;
    sub.connect(subGain).connect(master);
    sub.start();

    // ship engines
    const sSrc = src(this._makeNoiseBuffer(ctx, 2.2, 0.5));
    const sFilt = ctx.createBiquadFilter();
    sFilt.type = 'bandpass'; sFilt.frequency.value = 520; sFilt.Q.value = 0.55;
    const sGain = ctx.createGain(); sGain.gain.value = 0;
    sSrc.connect(sFilt).connect(sGain).connect(master);

    // deluge / steam hiss
    const dSrc = src(this._makeNoiseBuffer(ctx, 2.0, 0.8));
    const dFilt = ctx.createBiquadFilter();
    dFilt.type = 'highpass'; dFilt.frequency.value = 2600;
    const dGain = ctx.createGain(); dGain.gain.value = 0;
    dSrc.connect(dFilt).connect(dGain).connect(master);

    // RCS / flip puffs
    const rSrc = src(this._makeNoiseBuffer(ctx, 1.0, 0.9));
    const rFilt = ctx.createBiquadFilter();
    rFilt.type = 'bandpass'; rFilt.frequency.value = 3200; rFilt.Q.value = 0.8;
    const rGain = ctx.createGain(); rGain.gain.value = 0;
    rSrc.connect(rFilt).connect(rGain).connect(master);

    this.nodes = { master, bFilt, bGain, sub, subGain, sFilt, sGain, dGain, rGain };
  }

  async setEnabled(on) {
    this.enabled = !!on;
    if (this.enabled && !this.ctx) {
      try { this._build(); } catch (e) { this.enabled = false; return false; }
    }
    if (!this.ctx) return this.enabled;
    try {
      if (this.enabled && this.ctx.state === 'suspended') await this.ctx.resume();
    } catch (e) { /* ignore */ }
    const now = this.ctx.currentTime;
    this.nodes.master.gain.setTargetAtTime(this.enabled ? 0.5 : 0, now, 0.06);
    return this.enabled;
  }

  toggle() { return this.setEnabled(!this.enabled); }

  /** Feed the per-frame view state. Cheap no-op while disabled / unsupported. */
  update(view) {
    if (!this.enabled || !this.ctx || !this.nodes || !view) return;
    const now = this.ctx.currentTime;
    const n = this.nodes;
    const thrB = Math.max(0, Math.min(1, view.thrB || 0));
    const thrS = Math.max(0, Math.min(1, view.thrS || 0));
    const pad = Math.max(0, Math.min(1, view.nearPadThrust || 0));
    const deluge = Math.max(0, Math.min(1, view.deluge || 0));
    const atmo = 1 - 0.8 * Math.max(0, Math.min(1, view.spaceK || 0)); // vacuum quiet
    const flip = !view.stacked && view.tSep != null
      ? Math.max(0, Math.min(1, 1 - Math.abs((view.t - (view.tSep + 5.4)) / 2.0)))
      : 0;

    const gB = (thrB * 0.42 + pad * 0.5) * atmo * 0.9;
    n.bGain.gain.setTargetAtTime(gB, now, 0.12);
    n.bFilt.frequency.setTargetAtTime(95 + 160 * thrB + 80 * pad, now, 0.15);
    n.subGain.gain.setTargetAtTime((thrB * 0.28 + pad * 0.35) * atmo * 0.65, now, 0.15);
    n.sub.frequency.setTargetAtTime(42 + 18 * pad + 6 * thrB, now, 0.2);
    n.sGain.gain.setTargetAtTime(thrS * 0.24 * atmo, now, 0.12);
    n.sFilt.frequency.setTargetAtTime(420 + 260 * thrS, now, 0.2);
    n.dGain.gain.setTargetAtTime(deluge * 0.16 * atmo, now, 0.2);
    n.rGain.gain.setTargetAtTime(flip * 0.18, now, 0.1);
  }
}
