// All sounds are synthesized at startup — no audio files to download or cache.
// Positional sounds go through HRTF panners, which matters a lot in VR.

export class Sfx {
  constructor(listener) {
    this.listener = listener;
    this.ctx = listener.context;
    this.out = listener.getInput();
    this.bufs = {};
    this.groans = 0;
    this.make();
  }

  buf(dur, fn) {
    const sr = this.ctx.sampleRate;
    const n = Math.floor(sr * dur);
    const b = this.ctx.createBuffer(1, n, sr);
    const d = b.getChannelData(0);
    const st = { lp: 0, ph: 0 };
    for (let i = 0; i < n; i++) d[i] = Math.max(-1, Math.min(1, fn(i / sr, st)));
    return b;
  }

  make() {
    const N = () => Math.random() * 2 - 1;
    const shot = (dur, decay, lp, thumpF, thump) =>
      this.buf(dur, (t, s) => {
        s.lp += (N() - s.lp) * lp;
        return s.lp * Math.exp(-t * decay) * 1.4 + Math.sin(2 * Math.PI * (thumpF * t - thumpF * 0.6 * t * t)) * Math.exp(-t * 16) * thump;
      });
    this.bufs.pistol = shot(0.35, 22, 0.35, 110, 0.7);
    this.bufs.rifle = shot(0.25, 30, 0.45, 120, 0.6);
    this.bufs.lmg = shot(0.28, 26, 0.4, 90, 0.75);
    this.bufs.shotgun = shot(0.6, 9, 0.22, 70, 1.0);
    this.bufs.magnum = shot(0.6, 11, 0.28, 80, 1.0);
    this.bufs.dry = this.buf(0.05, (t) => N() * Math.exp(-t * 400) * 0.6);
    this.bufs.reload = this.buf(0.55, (t) => {
      const c = (t0) => (t > t0 && t < t0 + 0.03 ? N() * Math.exp(-(t - t0) * 250) : 0);
      return (c(0) + c(0.32) * 1.3) * 0.7;
    });
    this.bufs.hit = this.buf(0.06, (t) => Math.sin(2 * Math.PI * 1900 * t) * Math.exp(-t * 60) * 0.5);
    this.bufs.kill = this.buf(0.16, (t) => Math.sin(2 * Math.PI * (t < 0.06 ? 1400 : 2100) * t) * Math.exp(-t * 25) * 0.5);
    this.bufs.hurt = this.buf(0.35, (t, s) => {
      s.lp += (N() - s.lp) * 0.08;
      return (Math.sin(2 * Math.PI * 55 * t) * 0.9 + s.lp * 2) * Math.exp(-t * 9);
    });
    this.bufs.buy = this.buf(0.6, (t) => (Math.sin(2 * Math.PI * 880 * t) + (t > 0.09 ? Math.sin(2 * Math.PI * 1320 * t) : 0)) * Math.exp(-t * 6) * 0.3);
    this.bufs.deny = this.buf(0.25, (t) => Math.sign(Math.sin(2 * Math.PI * 150 * t)) * Math.exp(-t * 10) * 0.2);
    this.bufs.wave = this.buf(4, (t) => {
      const env = Math.min(1, t / 0.6) * Math.exp(-Math.max(0, t - 1.5) * 1.6);
      const drone = Math.sin(2 * Math.PI * 55 * t) + 0.6 * Math.sin(2 * Math.PI * 55.6 * 1.5 * t) + 0.4 * Math.sin(2 * Math.PI * 110.3 * t);
      const bell = Math.sin(2 * Math.PI * 233 * t) * Math.exp(-t * 2) * 0.6 + Math.sin(2 * Math.PI * 349 * t) * Math.exp(-t * 2.5) * 0.3;
      return (drone * 0.35 + bell) * env * 0.7;
    });
    this.bufs.cleared = this.buf(1.6, (t) => {
      const notes = [440, 554, 659, 880];
      let v = 0;
      notes.forEach((f, i) => {
        const t0 = i * 0.14;
        if (t > t0) v += Math.sin(2 * Math.PI * f * (t - t0)) * Math.exp(-(t - t0) * 3);
      });
      return v * 0.22;
    });
    this.bufs.smash = this.buf(1.0, (t, s) => {
      const n = N();
      const hp = n - s.lp;
      s.lp = n;
      let tink = 0;
      for (const f of [2900, 3700, 4400, 5200]) tink += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * (8 + f / 900));
      return hp * Math.exp(-t * 7) * 0.5 + tink * 0.12;
    });
    this.bufs.down = this.buf(1.4, (t) => Math.sin(2 * Math.PI * (220 - 120 * t) * t) * Math.exp(-t * 2) * 0.4);
    for (let k = 0; k < 3; k++) {
      const f0 = 70 + Math.random() * 45, dur = 1.1 + Math.random() * 0.6;
      this.bufs['groan' + k] = this.buf(dur, (t, s) => {
        const f = f0 * (1 + 0.12 * Math.sin(2 * Math.PI * (2.5 + k) * t)) * (1 - 0.2 * t / dur);
        s.ph += (2 * Math.PI * f) / this.ctx.sampleRate;
        let v = 0;
        for (let h = 1; h <= 7; h++) v += Math.sin(h * s.ph) / h;
        s.lp += (N() - s.lp) * 0.1;
        const env = Math.pow(Math.sin((Math.PI * t) / dur), 0.7);
        return (v * 0.5 + s.lp * 0.6) * env * 0.55;
      });
    }
    this.bufs.zdie = this.buf(0.9, (t, s) => {
      s.ph += (2 * Math.PI * (90 - 50 * t)) / this.ctx.sampleRate;
      let v = 0;
      for (let h = 1; h <= 6; h++) v += Math.sin(h * s.ph) / h;
      return v * Math.exp(-t * 3.5) * 0.45;
    });
  }

  resume() {
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  play(name, { pos = null, vol = 1, rate = 1 } = {}) {
    const b = this.bufs[name];
    if (!b || this.ctx.state !== 'running') return null;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g);
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 1.5;
      p.rolloffFactor = 1.3;
      p.maxDistance = 80;
      if (p.positionX) {
        p.positionX.value = pos.x;
        p.positionY.value = pos.y;
        p.positionZ.value = pos.z;
      } else p.setPosition(pos.x, pos.y, pos.z);
      g.connect(p).connect(this.out);
    } else g.connect(this.out);
    src.start();
    return src;
  }

  groan(pos) {
    if (this.groans >= 4) return;
    const s = this.play('groan' + ((Math.random() * 3) | 0), { pos, vol: 0.8, rate: 0.85 + Math.random() * 0.3 });
    if (!s) return;
    this.groans++;
    s.onended = () => this.groans--;
  }
}
