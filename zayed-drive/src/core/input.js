// Keyboard, gamepad and touch merged into one { steer, throttle, brake, hand } state.
import { clamp, damp } from './util.js';
export class Input {
  constructor(onAction, canvas) {
    this.k = new Set(); this.steer = 0; this.t = { steer: 0, gas: 0, brake: 0, hand: 0 }; this.look = { x: 0, y: 0, idle: 9 }; this.padPrev = []; this.on = onAction; this.enabled = false;
    const ACT = { KeyC: 'camera', KeyR: 'reset', KeyM: 'map', Escape: 'menu', KeyT: 'time', KeyX: 'aids', KeyN: 'mute', KeyQ: 'down', KeyE: 'up', KeyG: 'auto' };
    addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey) return; if (this.enabled && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (!e.repeat && ACT[e.code]) onAction(ACT[e.code]); this.k.add(e.code); });
    addEventListener('keyup', (e) => this.k.delete(e.code)); addEventListener('blur', () => this.k.clear());
    let drag = null; canvas.addEventListener('pointerdown', (e) => { drag = [e.pointerId, e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (drag?.[0] !== e.pointerId) return; this.look.x -= (e.clientX - drag[1]) * .005; this.look.y = clamp(this.look.y + (e.clientY - drag[2]) * .003, -.35, .9); this.look.idle = 0; drag[1] = e.clientX; drag[2] = e.clientY; }); const end = () => (drag = null); canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    const $ = (i) => document.getElementById(i), hold = (el, key) => { el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); this.t[key] = 1; el.classList.add('on'); }); for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { this.t[key] = 0; el.classList.remove('on'); }); };
    hold($('tGas'), 'gas'); hold($('tBrake'), 'brake'); hold($('tHand'), 'hand');
    const pad = $('pad'), nub = pad.firstElementChild, mv = (e) => { const r = pad.getBoundingClientRect(), v = clamp((e.clientX - r.left - r.width / 2) / (r.width / 2 - 30), -1, 1); this.t.steer = -v; nub.style.transform = `translateX(${v * (r.width / 2 - 48)}px)`; };
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); pad.setPointerCapture(e.pointerId); this.padOn = true; mv(e); }); pad.addEventListener('pointermove', (e) => this.padOn && mv(e)); for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => { this.padOn = false; this.t.steer = 0; nub.style.transform = ''; });
  }
  read(dt, speed) {
    const k = this.k, any = (...a) => a.some(c => k.has(c)); let steer = (any('KeyA', 'ArrowLeft') ? 1 : 0) - (any('KeyD', 'ArrowRight') ? 1 : 0), gas = any('KeyW', 'ArrowUp') ? 1 : 0, brake = any('KeyS', 'ArrowDown') ? 1 : 0, hand = any('Space') ? 1 : 0, back = any('KeyB'), analog = null;
    const p = navigator.getGamepads?.()?.[0]; if (p) { const dz = (v) => (Math.abs(v) < .1 ? 0 : (v - Math.sign(v) * .1) / .9), s = dz(p.axes[0] || 0); if (s) analog = -s * Math.abs(s) ** .4; gas = Math.max(gas, p.buttons[7]?.value || 0); brake = Math.max(brake, p.buttons[6]?.value || 0); if (p.buttons[0]?.pressed) hand = 1; if (p.buttons[1]?.pressed) back = true; const lx = dz(p.axes[2] || 0), ly = dz(p.axes[3] || 0); if (lx || ly) { this.look.x -= lx * dt * 2.6; this.look.y = clamp(this.look.y + ly * dt * 1.4, -.35, .9); this.look.idle = 0; } [[3, 'camera'], [2, 'reset'], [9, 'menu'], [8, 'map'], [4, 'down'], [5, 'up']].forEach(([i, a]) => { const d = p.buttons[i]?.pressed; if (d && !this.padPrev[i]) this.on(a); this.padPrev[i] = d; }); }
    if (this.t.steer) analog = this.t.steer * Math.abs(this.t.steer) ** .35; gas = Math.max(gas, this.t.gas); brake = Math.max(brake, this.t.brake); hand = Math.max(hand, this.t.hand);
    if (analog !== null) this.steer = damp(this.steer, analog, 16, dt); else { const rate = steer === 0 ? 7 : Math.sign(steer) !== Math.sign(this.steer) ? 9 : 4.2 - Math.min(2, speed / 40); this.steer = damp(this.steer, steer, rate, dt); }
    this.look.idle += dt; if (this.look.idle > 2.2 && speed > 3) { this.look.x = damp(this.look.x, 0, 3, dt); this.look.y = damp(this.look.y, 0, 3, dt); }
    return this.enabled ? { steer: this.steer, throttle: gas, brake, hand, back } : { steer: 0, throttle: 0, brake: 0, hand: 1, back: false };
  }
}
