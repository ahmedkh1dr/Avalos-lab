// Decodes data/chunks/*.bin into ground, kerb and road-paint geometry.
import * as THREE from 'three';
import { KERB } from '../core/config.js';
const FLAT = new Set([0, 1, 10]);   // road surfaces sit KERB below everything else

export function buildGround(buf, ox, oz, terrain) {
  const dv = new DataView(buf); let o = 0; const u32 = () => { const v = dv.getUint32(o, true); o += 4; return v; };
  const layers = []; let nv = 0, ni = 0;
  for (let k = u32(); k > 0; k--) { const s = u32(), v = u32(), i = u32(), w = v < 65536 ? 2 : 4; layers.push({ s, v, i, w, vo: o, io: o + v * 4 }); o += v * 4 + Math.ceil(i * w / 4) * 4; nv += v; ni += i; }
  const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), surf = new Uint8Array(nv), idx = new Uint32Array(ni), sl = [0, 0];
  let vb = 0, ib = 0;
  for (const l of layers) {
    const up = FLAT.has(l.s) ? 0 : l.s === 7 ? -.1 : KERB;
    for (let i = 0; i < l.v; i++) {
      const x = ox + dv.getUint16(l.vo + i * 4, true) / 100, z = oz + dv.getUint16(l.vo + i * 4 + 2, true) / 100, k = vb + i;
      pos[k * 3] = x - ox; pos[k * 3 + 1] = terrain.height(x, z) + up; pos[k * 3 + 2] = z - oz;
      terrain.slope(x, z, sl); const m = 127 / Math.hypot(sl[0], sl[1], 1); nrm[k * 4] = -sl[0] * m; nrm[k * 4 + 1] = m; nrm[k * 4 + 2] = -sl[1] * m; surf[k] = l.s;
    }
    for (let i = 0; i < l.i; i++) idx[ib + i] = vb + (l.w === 2 ? dv.getUint16(l.io + i * 2, true) : dv.getUint32(l.io + i * 4, true));
    vb += l.v; ib += l.i;
  }
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.BufferAttribute(pos, 3)); ground.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true)); ground.setAttribute('surf', new THREE.BufferAttribute(surf, 1)); ground.setIndex(new THREE.BufferAttribute(idx, 1)); ground.computeBoundingSphere();

  const strip = (n) => ({ p: new Float32Array(n * 12), n: new Float32Array(n * 12), c: new Float32Array(n * 12), u: new Float32Array(n * 8), i: new Uint32Array(n * 6), k: 0 });
  const put = (S, pts, nn, cc, uv) => { const k = S.k++; for (let v = 0; v < 4; v++) { S.p.set(pts[v], k * 12 + v * 3); S.n.set(nn, k * 12 + v * 3); S.c.set(cc, k * 12 + v * 3); } if (uv) S.u.set(uv, k * 8); S.i.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3], k * 6); };
  const fin = (S) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(S.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(S.n, 3)); g.setAttribute('color', new THREE.BufferAttribute(S.c, 3)); g.setAttribute('uv', new THREE.BufferAttribute(S.u, 2)); g.setIndex(new THREE.BufferAttribute(S.i, 1)); g.computeBoundingSphere(); return g; };
  const i32 = () => { const v = dv.getInt32(o, true); o += 4; return v; };
  const H = (x, z) => terrain.height(ox + x, oz + z);

  const nk = u32() / 5, K = strip(nk * 2); let run = 0, lx = 1e9, lz = 1e9;
  for (let k = 0; k < nk; k++) {
    const x1 = i32() / 100, z1 = i32() / 100, x2 = i32() / 100, z2 = i32() / 100, painted = i32(), dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz) || 1;
    if (Math.abs(x1 - lx) + Math.abs(z1 - lz) > .03) run = 0; lx = x2; lz = z2;
    const rx = dz / len, rz = -dx / len, y1 = H(x1, z1), y2 = H(x2, z2), t = KERB + .012, w = .17;   // r points away from the road
    const u0 = painted ? run / 1.6 : .2, u1 = painted ? (run + len) / 1.6 : .2, col = painted ? [.95, .95, .95] : [.72, .71, .69]; run += len;
    put(K, [[x1, y1 - .05, z1], [x2, y2 - .05, z2], [x2, y2 + t, z2], [x1, y1 + t, z1]], [-rx, .15, -rz], col, [u0, 0, u1, 0, u1, 1, u0, 1]);
    put(K, [[x1, y1 + t, z1], [x2, y2 + t, z2], [x2 + rx * w, y2 + t, z2 + rz * w], [x1 + rx * w, y1 + t, z1 + rz * w]], [0, 1, 0], col, [u0, 0, u1, 0, u1, 1, u0, 1]);
  }
  const nm = u32() / 6, M = strip(nm);
  for (let k = 0; k < nm; k++) {
    const x1 = i32() / 100, z1 = i32() / 100, x2 = i32() / 100, z2 = i32() / 100, w = i32() / 200, kind = i32(), dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz) || 1, rx = -dz / len * w, rz = dx / len * w, e = .022;
    put(M, [[x1 + rx, H(x1 + rx, z1 + rz) + e, z1 + rz], [x2 + rx, H(x2 + rx, z2 + rz) + e, z2 + rz], [x2 - rx, H(x2 - rx, z2 - rz) + e, z2 - rz], [x1 - rx, H(x1 - rx, z1 - rz) + e, z1 - rz]], [0, 1, 0], kind ? [.72, .5, .1] : [.7, .69, .64]);
  }
  return { ground, kerb: nk ? fin(K) : null, paint: nm ? fin(M) : null };
}
