// Synthesised V12, tyres, wind and impacts. No sound files.
import { clamp } from './util.js';
export class Sound {
  start() {
    if (this.c) { this.c.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.c = new C(), out = this.out = c.createGain(); out.gain.value = .5; const comp = c.createDynamicsCompressor(); out.connect(comp).connect(c.destination);
    // one engine cycle: strong 6th order (12 cylinders fire 6x per rev), plus uneven half-orders for texture
    const wave = (amps) => { const n = 64, re = new Float32Array(n), im = new Float32Array(n); for (const [k, a] of amps) { re[k] = a * Math.cos(k * 1.7); im[k] = a * Math.sin(k * 1.7); } return c.createPeriodicWave(re, im); };
    const W = [wave([[3, .35], [6, 1], [9, .3], [12, .75], [15, .12], [18, .5], [24, .35], [30, .2], [36, .16]]), wave([[1, .25], [2, .3], [4, .22], [5, .2], [6, .8], [7, .25], [11, .2], [12, .6], [13, .18], [18, .4], [48, .1]])];
    this.osc = W.map((w, i) => { const o = c.createOscillator(); o.setPeriodicWave(w); o.detune.value = i * 7; o.start(); return o; });
    const sh = c.createWaveShaper(), cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; cv[i] = Math.tanh(x * 2.6) * .8 + Math.tanh(x * 9) * .16; } sh.curve = cv; this.drive = c.createGain(); this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = .8; const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1450; pk.gain.value = 5; pk.Q.value = .9; this.eng = c.createGain(); this.eng.gain.value = 0;
    this.osc.forEach(o => o.connect(this.drive)); this.drive.connect(sh).connect(this.lp).connect(pk).connect(this.eng).connect(out);
    const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const nz = (type, f, q) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(out); s.start(); return { fl, g }; };
    this.wind = nz('bandpass', 500, .5); this.tyre = nz('bandpass', 900, 5); this.roll = nz('lowpass', 240, .6); this.intake = nz('bandpass', 700, 1.4); this.buf = b;
  }
  set(g, v) { g.setTargetAtTime(v, this.c.currentTime, .03); }
  update(car, inside) {
    if (!this.c) return; const r = car.rpm, t = car.shiftT > 0 ? .1 : car.throttle, v = Math.hypot(car.vx, car.vz), f = r / 120; for (const o of this.osc) this.set(o.frequency, f); const n = r / 8600;
    this.set(this.drive.gain, .22 + t * .5); this.set(this.lp.frequency, (500 + n * 2600 + t * 3600) * (inside ? .55 : 1)); this.set(this.eng.gain, (.1 + n * .13 + t * .16) * (inside ? 1.1 : 1)); this.set(this.intake.g.gain, t * n * .12); this.set(this.intake.fl.frequency, 400 + n * 900);
    this.set(this.wind.g.gain, clamp(v / 90, 0, 1) ** 1.6 * (inside ? .2 : .42)); this.set(this.wind.fl.frequency, 300 + v * 12); this.set(this.roll.g.gain, clamp(v / 50, 0, 1) * (car.w.some(k => k.surf) ? .7 : .22)); const s = car.slipOut * (car.w.some(k => k.surf) ? .15 : 1); this.set(this.tyre.g.gain, s * .4); this.set(this.tyre.fl.frequency, 760 + s * 420 + v * 4);
  }
  hit(k) { if (!this.c || k < .8) return; const s = this.c.createBufferSource(), g = this.c.createGain(), f = this.c.createBiquadFilter(); s.buffer = this.buf; f.type = 'lowpass'; f.frequency.value = 300 + k * 110; const t = this.c.currentTime; g.gain.setValueAtTime(Math.min(1.1, k * .09), t); g.gain.exponentialRampToValueAtTime(.001, t + .35); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + .4); }
  mute(m) { this.muted = m; if (this.out) this.out.gain.value = m ? 0 : .5; }
  pause(p) { if (this.c) p ? this.c.suspend() : this.c.resume(); }
}
