// Chase, cockpit and bonnet cameras, plus the slow orbit behind the menu.
import * as THREE from 'three';
import { damp, clamp, angleDelta } from './util.js';
export const MODES = ['Third person', 'Cockpit', 'Bonnet'];
export class CameraRig {
  constructor(cam) { this.cam = cam; this.mode = 0; this.yaw = 0; this.t = 0; this.shake = 0; this.v = new THREE.Vector3(); this.h = 0; this.dist = 6; }
  snap(car) { this.yaw = car.yaw; this.h = car.y; }
  update(dt, car, model, look, back, terrain, menu) {
    const c = this.cam, v = Math.hypot(car.vx, car.vz); this.shake = Math.max(0, this.shake - dt * 2.5); this.t += dt; let fov;
    if (menu) { const a = car.yaw + .62 + Math.sin(this.t * .1) * .35, w = innerWidth / innerHeight, off = w > 1.2 ? 1.25 : 0; const d = w < 1 ? 8.5 : 6.4; c.position.set(car.x + Math.sin(a) * d, 0, car.z + Math.cos(a) * d); c.position.y = Math.max(car.y + 1.25, terrain.height(c.position.x, c.position.z) + .6); const rx = Math.cos(a), rz = -Math.sin(a); this.v.set(car.x - rx * off * 1.5, car.y + (w < 1 ? -1 : .55), car.z - rz * off * 1.5); c.lookAt(this.v); fov = 40; }
    else if (this.mode === 0) {
      const mv = v > 4 && car.gear > 0 ? Math.atan2(car.vx, car.vz) : car.yaw, aim = car.yaw + clamp(angleDelta(car.yaw, mv), -.6, .6) * .55; this.yaw += angleDelta(this.yaw, aim) * (1 - Math.exp(-(3.2 + v * .1) * dt)); this.h = damp(this.h, car.y, 11, dt);
      const a = this.yaw + look.x + (back ? Math.PI : 0), el = clamp(.2 + look.y, -.1, 1.3); this.dist = damp(this.dist, 5.6 + clamp(car.ax * .05, -.5, .5) + v * .008, 4, dt); let d = this.dist; const cut = this.sight ? this.sight(car.x, car.z, car.x - Math.sin(a) * d * 1.08, car.z - Math.cos(a) * d * 1.08) : 1; this.cut = cut < (this.cut ?? 1) ? cut : damp(this.cut ?? 1, cut, 3, dt); d = Math.max(2.6, d * this.cut); const hd = Math.cos(el) * d;
      c.position.set(car.x - Math.sin(a) * hd, this.h + .78 + Math.sin(el) * d, car.z - Math.cos(a) * hd); c.position.y = Math.max(c.position.y, terrain.height(c.position.x, c.position.z) + .45); this.v.set(car.x + Math.sin(a) * 1.2, this.h + .95, car.z + Math.cos(a) * 1.2); c.lookAt(this.v); fov = 54 + clamp(v * .2, 0, 17);
    } else {
      const p = this.mode === 1 ? model.spec.eye : model.spec.hood; this.v.set(p[0], p[1], p[2] - (this.mode === 1 ? car.ax * .0012 : 0)); model.car.body.localToWorld(this.v); c.position.copy(this.v); model.car.body.getWorldQuaternion(c.quaternion);
      const ex = new THREE.Quaternion().setFromEuler(new THREE.Euler(-look.y * .7 - (this.mode === 1 ? .035 : .02), Math.PI + look.x + (back ? Math.PI : 0) + car.steer * (this.mode === 1 ? .22 : .08), 0, 'YXZ')); c.quaternion.multiply(ex); fov = (this.mode === 1 ? 66 : 62) + clamp(v * .13, 0, 12);
    }
    const s = this.shake * .05 + (v > 45 && !menu ? (v - 45) * .00007 : 0); if (s) { c.position.x += (Math.random() - .5) * s; c.position.y += (Math.random() - .5) * s; }
    if (innerWidth < innerHeight) fov = Math.min(88, fov * 1.32); c.fov = damp(c.fov, fov, 6, dt); c.near = this.mode && !menu ? .06 : .3; c.updateProjectionMatrix();
  }
}
