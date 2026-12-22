// Four-wheel vehicle model: combined-slip tyres, load transfer, V12 torque curve, gearbox, aero, hills, collisions.
import { clamp, damp } from '../core/util.js';
const G = 9.81, DT = 1 / 240;
const grip = (r) => Math.sin(1.55 * Math.atan(1.35 * r)) * 1.0;     // peaks near r = 1.2, falls away gently

export class Vehicle {
  constructor(spec, world) { this.s = spec; this.world = world; this.near = new Set(); this.sl = [0, 0]; this.assist = true; this.auto = true; this.reset(0, 0, 0); }
  reset(x, z, a) {
    Object.assign(this, { x, z, yaw: a, vx: 0, vz: 0, r: 0, steer: 0, gear: 1, rpm: this.s.idle, throttle: 0, brake: 0, hand: 0, shiftT: 0, ax: 0, ay: 0, acc: 0, impact: 0, slipOut: 0, kmh: 0 });
    this.w = [0, 1, 2, 3].map(() => ({ om: 0, rot: 0, y: this.world.terrain.height(x, z), slip: 0, load: 0, surf: 0 })); this.y = this.w[0].y; this.vy = 0; this.pitch = 0; this.vp = 0; this.roll = 0; this.vr = 0; this.warm = 0;
  }
  torqueAt(rpm) { const T = this.s.torque; if (rpm <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (rpm < T[i][0]) return T[i - 1][1] + (T[i][1] - T[i - 1][1]) * (rpm - T[i - 1][0]) / (T[i][0] - T[i - 1][0]); return 0; }
  ratio() { return (this.gear < 0 ? -this.s.reverse : this.gear === 0 ? 0 : this.s.gears[this.gear - 1]) * this.s.final; }
  shift(d) { const g = this.gear + d; if (g < -1 || g > this.s.gears.length || this.shiftT > 0) return; const v = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); if (g === -1 && v > 3) return; if (d < 0 && g > 0 && Math.abs(v) / this.s.wheelRadius * this.s.gears[g - 1] * this.s.final * 9.549 > this.s.limiter) return; this.gear = g === 0 ? (d > 0 ? 1 : -1) : g; this.shiftT = this.s.shiftTime; }

  update(dt, input) {
    // wheels feel for the ground once per frame, four times for the big steps
    const s = this.s; this.acc = Math.min(this.acc + dt, .1); this.impact = 0;
    const v = Math.hypot(this.vx, this.vz), lim = this.assist ? s.maxSteer / (1 + Math.pow(v / 17, 1.65)) + .018 : s.maxSteer / (1 + Math.pow(v / 32, 1.4));
    // countersteer help: allow more lock in the direction of a slide
    const fwd = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw), lat = this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw), beta = v > 4 && fwd > 0 ? Math.atan2(lat, fwd) : 0;
    let want = input.steer * lim; if (this.assist && Math.abs(beta) > .06) want += clamp(beta * .75, -.4, .4); this.steerT = clamp(want, -s.maxSteer, s.maxSteer);
    let th = input.throttle, br = input.brake;
    if (this.auto) { if (this.gear > 0 && br > .1 && fwd < .8 && th < .05) { this.gear = -1; } else if (this.gear < 0 && th > .1 && fwd > -.8) { this.gear = 1; } if (this.gear < 0) [th, br] = [br, th]; }
    this.thT = th; this.brT = br; this.hand = input.hand;
    while (this.acc >= DT) { this.acc -= DT; this.step(DT); }
    this.kmh = Math.abs(this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw)) * 3.6; this.beta = beta;
  }
  step(dt) {
    const s = this.s, w = this.w, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), R = s.wheelRadius;
    this.steer = damp(this.steer, this.steerT, 11, dt); this.throttle = damp(this.throttle, this.thT, 14, dt); this.brake = damp(this.brake, this.brT, 18, dt);
    const u = this.vx * sn + this.vz * cs, v = this.vx * cs - this.vz * sn, spd = Math.hypot(u, v);        // u forward, v to the car's left (+x)
    // --- gearbox and engine
    const drv = (w[0].om + w[1].om) * .5 * s.awdFront + (w[2].om + w[3].om) * .5 * (1 - s.awdFront), rt = this.ratio(), wr = Math.abs(drv * rt) * 9.549;
    if (this.shiftT > 0) this.shiftT -= dt; const slipClutch = s.idle + this.throttle * 3300;
    const target = this.gear === 0 ? s.idle + this.throttle * 7000 : Math.max(wr, Math.abs(u) < 14 ? Math.min(slipClutch, Math.max(s.idle, wr + 2600 * this.throttle)) : s.idle); this.rpm = damp(this.rpm, clamp(target, s.idle, s.limiter), this.shiftT > 0 ? 30 : 22, dt);
    if (this.auto && this.gear > 0 && this.shiftT <= 0) { const at = 4300 + this.throttle * 4150; if (wr > at && this.gear < s.gears.length && !(w[2].slip > .3)) { this.gear++; this.shiftT = s.shiftTime; } else if (this.gear > 1) { const dn = wr * s.gears[this.gear - 2] / s.gears[this.gear - 1]; if (dn < at * .72 && dn < 7400) { this.gear--; this.shiftT = s.shiftTime * .8; } } }
    let Te = 0; if (this.shiftT <= 0 && rt) { Te = this.throttle * this.torqueAt(this.rpm); if (wr > s.limiter) Te = 0; Te -= (1 - this.throttle) * (28 + this.rpm * .011) * (wr > s.idle * 1.1 ? 1 : 0); }
    if (this.assist && this.throttle > 0) { const sl = Math.max(...w.map(k => k.slip * Math.sign(rt || 1))); if (sl > .1 && Te > 0) Te *= clamp(1 - (sl - .1) * 7, .06, 1); if (Math.abs(this.beta || 0) > .22 && spd > 9) Te *= clamp(1 - (Math.abs(this.beta) - .22) * 3.2, .15, 1); }
    const Tw = Te * rt * .92;
    // --- loads
    const Fd = s.drag * spd, down = s.downforce * u * u, L = s.wheelbase, a = s.cgToFront, b = L - a, W = s.mass * G, tl = s.mass * this.ax * s.cgHeight / L, tf = s.mass * this.ay * s.cgHeight / s.track;
    const Ff = Math.max(200, W * b / L - tl + down * .42), Fr = Math.max(200, W * a / L + tl + down * .58);
    const load = [Ff / 2 - tf * .48, Ff / 2 + tf * .48, Fr / 2 - tf * .52, Fr / 2 + tf * .52];   // ay > 0 = accelerating to the left, so the right side loads up
    let Fx = 0, Fy = 0, Mz = 0, worst = 0;
    for (let i = 0; i < 4; i++) {
      const k = w[i], [wx, wz] = s.wheels[i], fr = i < 2, st = fr ? this.steer * (1 + (this.steer * wx > 0 ? .06 : -.03)) : 0, cu = u - this.r * wx, cv = v + this.r * wz, c = Math.cos(st), q = Math.sin(st), vl = cu * c + cv * q, vs = -cu * q + cv * c;
      const N = Math.max(60, load[i]), mu = s.grip * (k.surf ? .52 : 1) * (1 - .055 * (N / 3900 - 1)), D = mu * N;
      let Td = Tw * (fr ? s.awdFront : 1 - s.awdFront) / 2, Tb = this.brake * s.brakeForce * R * (fr ? s.brakeBias : 1 - s.brakeBias) / 2; if (this.assist && k.slip < -.13 && spd > 3) Tb *= clamp(1 - (-k.slip - .13) * 9, .1, 1); if (!fr && this.hand) Tb += 3400 * this.hand; Tb += (k.surf ? 34 : 11) * (spd > .2 ? 1 : 0);
      const vd = Math.max(Math.abs(vl), 3.5), slip = (k.om * R - vl) / vd, al = Math.atan2(vs, Math.abs(vl) + 1.2), sx = slip / .1, sy = Math.tan(al) / .125, rho = Math.hypot(sx, sy) + 1e-6, F = D * grip(rho), fx = F * sx / rho, fy = -F * sy / rho;
      // implicit wheel spin so stiff tyres stay stable
      const I = 1.7 + (this.throttle > .02 && rt ? .0 : 0), stiff = D * 2.1 / .1 * R / vd * (rho > 1.6 ? .35 : 1); let om = k.om + dt * (Td - fx * R) / (I + dt * stiff * R), bt = dt * Tb / (I + dt * stiff * R); om = Math.abs(om) <= bt ? 0 : om - Math.sign(om) * bt; k.om = om; k.slip = slip; k.load = N; k.rot += om * dt; k.skid = rho > 1.35 && spd > 2 ? Math.min(1, (rho - 1.35) * .8) : 0; worst = Math.max(worst, k.skid);
      const X = fx * c - fy * q, Y = fx * q + fy * c; Fx += X; Fy += Y; Mz += Y * wz - X * wx;
    }
    this.slipOut = worst;
    Fx -= Fd * u; Fy -= Fd * v * 1.6; const m = s.mass;
    this.ax = damp(this.ax, Fx / m, 14, dt); this.ay = damp(this.ay, Fy / m, 14, dt);
    this.world.terrain.slope(this.x, this.z, this.sl); let axw = (Fx * sn + Fy * cs) / m - G * this.sl[0], azw = (Fx * cs - Fy * sn) / m - G * this.sl[1];
    this.vx += axw * dt; this.vz += azw * dt; this.r += Mz / s.inertia * dt; this.r *= 1 - dt * (.35 + (this.assist ? .9 : 0));
    // hold still at standstill
    if (spd < .5 && this.throttle < .03) { const k = Math.exp(-dt * 25); this.vx *= k; this.vz *= k; this.r *= k; for (const q of w) q.om *= k; }
    this.x += this.vx * dt; this.z += this.vz * dt; this.yaw += this.r * dt; this.collide(); this.body(dt);
  }
  // Suspension: heave, pitch and roll springs following the ground under each wheel
  body(dt) {
    const s = this.s, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), h = []; const live = this.warm > 30;
    for (let i = 0; i < 4; i++) { const [wx, wz] = s.wheels[i], k = this.w[i], x = this.x + wx * cs + wz * sn, z = this.z - wx * sn + wz * cs; const g = this.world.groundAt(x, z, live ? k.y + .3 : 1e6 * 0 + this.world.terrain.height(x, z)); k.surf = this.world.hitType; k.y = live ? damp(k.y, g, 55, dt) : g; h.push(k.y); }
    const mean = (h[0] + h[1] + h[2] + h[3]) / 4, tp = Math.atan2((h[2] + h[3] - h[0] - h[1]) / 2, s.wheelbase) - this.ax * .0026, tr = Math.atan2((h[0] + h[2] - h[1] - h[3]) / 2, s.track) - this.ay * -.0032;
    if (!live) { this.warm++; this.y = mean; this.pitch = tp; this.roll = tr; return; }
    const sp = (x, v, t, k, c) => { v += ((t - x) * k - v * c) * dt; return [x + v * dt, v]; };
    [this.y, this.vy] = sp(this.y, this.vy, mean, 520, 34); [this.pitch, this.vp] = sp(this.pitch, this.vp, tp, 420, 27); [this.roll, this.vr] = sp(this.roll, this.vr, tr, 460, 28);
    if (this.y < mean - .06) { this.y = mean - .06; this.vy = Math.max(0, this.vy); }
  }
  collide() {
    const s = this.s, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), hw = s.halfWidth, hl = s.halfLength; if (((this.tick = (this.tick | 0) + 1) & 3) === 0 || !this.near.size) this.world.colliders.query(this.x, this.z, 3.4, this.near);
    for (const o of this.near) {
      if (this.y + 1.1 < o.base || this.y > o.top) continue; let nx, nz, dep = 0, px, pz;                      // all in car space: x left, z forward; n pushes the car away
      const loc = (X, Z) => { const dx = X - this.x, dz = Z - this.z; return [dx * cs - dz * sn, dx * sn + dz * cs]; };
      if (o.t === 1) { const [x, z] = loc(o.x, o.z), qx = clamp(x, -hw, hw), qz = clamp(z, -hl, hl), dx = x - qx, dz = z - qz, d = Math.hypot(dx, dz); if (d >= o.r) continue; if (d > 1e-4) { nx = -dx / d; nz = -dz / d; dep = o.r - d; } else { const ex = hw - Math.abs(x), ez = hl - Math.abs(z); if (ex < ez) { nx = -Math.sign(x) || 1; nz = 0; dep = ex + o.r; } else { nx = 0; nz = -Math.sign(z) || 1; dep = ez + o.r; } } px = qx; pz = qz; }
      else {
        const [ax, az] = loc(o.x1, o.z1), [bx, bz] = loc(o.x2, o.z2); let t0 = 0, t1 = 1, hit = true; const dx = bx - ax, dz = bz - az;
        for (const [p, d, h] of [[ax, dx, hw], [az, dz, hl]]) { if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) hit = false; continue; } let a = (-h - p) / d, b = (h - p) / d; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } if (!hit || t0 >= t1) continue;
        const l = Math.hypot(dx, dz) || 1; let sx = -dz / l, sz = dx / l, dist = ax * sx + az * sz; if (dist > 0) { sx = -sx; sz = -sz; dist = -dist; } const best = [sx, sz, hw * Math.abs(sx) + hl * Math.abs(sz) + dist]; const mx = ax + dx * (t0 + t1) / 2, mz = az + dz * (t0 + t1) / 2;
        const x0 = ax + dx * t0, x1 = ax + dx * t1, z0 = az + dz * t0, z1 = az + dz * t1;
        for (const c of [[1, 0, hw + Math.max(x0, x1)], [-1, 0, hw - Math.min(x0, x1)], [0, 1, hl + Math.max(z0, z1)], [0, -1, hl - Math.min(z0, z1)]]) if (c[2] < best[2]) { best[0] = c[0]; best[1] = c[1]; best[2] = c[2]; }
        [nx, nz, dep] = best; px = mx; pz = mz;
      }
      if (dep <= 0) continue; dep = Math.min(dep, .5); const wnx = nx * cs + nz * sn, wnz = -nx * sn + nz * cs; this.x += wnx * dep; this.z += wnz * dep;
      const rx = px, rz = pz, vlx = this.vx * cs - this.vz * sn + this.r * rz, vlz = this.vx * sn + this.vz * cs - this.r * rx, vn = vlx * nx + vlz * nz; if (vn >= 0) continue;
      const cr = rz * nx - rx * nz, j = -(1.18) * vn / (1 / s.mass + cr * cr / s.inertia), tx = -nz, tz = nx, vt = vlx * tx + vlz * tz, crt = rz * tx - rx * tz, jt = clamp(-vt / (1 / s.mass + crt * crt / s.inertia), -.28 * j, .28 * j), ix = nx * j + tx * jt, iz = nz * j + tz * jt;
      this.vx += (ix * cs + iz * sn) / s.mass; this.vz += (-ix * sn + iz * cs) / s.mass; this.r += (cr * j + crt * jt) / s.inertia; this.impact = Math.max(this.impact, -vn); this.near.size && (this.hitPos = [px, pz]);
    }
  }
}
