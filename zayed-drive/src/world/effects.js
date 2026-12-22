// Skid marks, tyre smoke and dust.
import * as THREE from 'three';
import { glowTexture } from './textures.js';
export class Effects {
  constructor(scene) {
    const N = this.N = 1600; this.p = new Float32Array(N * 12); this.a = new Float32Array(N * 4); this.i = 0; const g = this.g = new THREE.BufferGeometry(), ix = []; for (let k = 0; k < N; k++) ix.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('al', new THREE.BufferAttribute(this.a, 1)); g.setIndex(ix); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide, vertexShader: 'attribute float al; varying float v; void main(){v=al; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float v; void main(){gl_FragColor=vec4(.02,.02,.02,v);}' });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 1; scene.add(o); this.last = [];
    const M = this.M = 160; this.sp = new Float32Array(M * 3).fill(-1e4); this.sd = Array.from({ length: M }, () => ({ l: 0 })); this.sa = new Float32Array(M * 4); this.j = 0; const sg = this.sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3)); sg.setAttribute('d', new THREE.BufferAttribute(this.sa, 4));
    this.sm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: glowTexture() }, h: { value: 800 }, li: { value: 1 } }, vertexShader: 'attribute vec4 d; varying vec4 v; uniform float h; void main(){v=d; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=min(400.,(.5+d.y*2.6)*h/-p.z); gl_Position=projectionMatrix*p;}', fragmentShader: 'varying vec4 v; uniform sampler2D map; uniform float li; void main(){float a=texture2D(map,gl_PointCoord).a*v.x; gl_FragColor=vec4(mix(vec3(.8),vec3(.72,.6,.43),v.z)*li,a);}' }); const s = new THREE.Points(sg, this.sm); s.frustumCulled = false; s.renderOrder = 3; scene.add(s); this.acc = 0;
  }
  update(dt, car, spec, light) {
    const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw), sp = Math.hypot(car.vx, car.vz); this.sm.uniforms.li.value = light; this.sm.uniforms.h.value = innerHeight; this.acc += dt; const puff = this.acc > .03; if (puff) this.acc = 0; let ch = false;
    car.w.forEach((k, i) => {
      const [wx, wz] = spec.wheels[i], x = car.x + wx * cs + wz * sn, z = car.z - wx * sn + wz * cs, w = i > 1 ? .15 : .12, on = k.skid > .12 && !k.surf, L = this.last[i], al = Math.min(.55, k.skid * .7);
      if (on) { const q = [x + cs * w, k.y + .03, z - sn * w, x - cs * w, k.y + .03, z + sn * w]; if (L && Math.hypot(L.x - x, L.z - z) > .22) { if (Math.hypot(L.x - x, L.z - z) < 3) { const b = this.i++ % this.N; this.p.set([L.q[0], L.q[1], L.q[2], L.q[3], L.q[4], L.q[5], q[3], q[4], q[5], q[0], q[1], q[2]], b * 12); this.a.set([L.al, L.al, al, al], b * 4); ch = true; } this.last[i] = { x, z, q, al }; } else if (!L) this.last[i] = { x, z, q, al }; } else this.last[i] = null;
      if (puff && ((k.skid > .45 && !k.surf) || (k.surf && sp > 6 && i > 1))) { const n = this.j++ % this.M, d = this.sd[n]; d.l = 1; d.dust = k.surf ? 1 : 0; d.o = k.surf ? Math.min(.3, sp * .012) : k.skid * .24; d.v = [car.vx * .15 + (Math.random() - .5), .7 + Math.random() * .6, car.vz * .15 + (Math.random() - .5)]; this.sp.set([x, k.y + .2, z], n * 3); }
    });
    if (ch) { this.g.attributes.position.needsUpdate = true; this.g.attributes.al.needsUpdate = true; }
    for (let n = 0; n < this.M; n++) { const d = this.sd[n]; if (d.l <= 0) { this.sa[n * 4] = 0; continue; } d.l -= dt * .75; for (let q = 0; q < 3; q++) this.sp[n * 3 + q] += d.v[q] * dt; this.sa.set([Math.max(0, d.l) * d.o, 1 - d.l, d.dust, 0], n * 4); } this.sg.attributes.position.needsUpdate = true; this.sg.attributes.d.needsUpdate = true;
  }
}
