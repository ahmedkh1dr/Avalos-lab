// Collects quads/triangles for the facade material (position, normal, tint, facade uv + layer).
import * as THREE from 'three';
export class MeshBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; this.i = []; }
  vert(x, y, z, nx, ny, nz, c, u, v, l) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c[0], c[1], c[2]); this.f.push(u, v, l); return this.p.length / 3 - 1; }
  // a,b,c,d counter-clockwise seen from outside
  quad(a, b, c, d, col, l = 0, uv = [0, 0, 1, 0, 1, 1, 0, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const m = Math.hypot(nx, ny, nz) || 1; nx /= m; ny /= m; nz /= m;
    const k = this.vert(...a, nx, ny, nz, col, uv[0], uv[1], l); this.vert(...b, nx, ny, nz, col, uv[2], uv[3], l); this.vert(...c, nx, ny, nz, col, uv[4], uv[5], l); this.vert(...d, nx, ny, nz, col, uv[6], uv[7], l);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(a, b, c, col, l, uv) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const m = Math.hypot(nx, ny, nz) || 1;
    const k = this.vert(...a, nx / m, ny / m, nz / m, col, uv[0], uv[1], l); this.vert(...b, nx / m, ny / m, nz / m, col, uv[2], uv[3], l); this.vert(...c, nx / m, ny / m, nz / m, col, uv[4], uv[5], l); this.i.push(k, k + 1, k + 2);
  }
  // Box centred on x,z, rotated by a (heading), sizes along right / up / forward
  box(x, y, z, a, w, h, d, col, l = 0, uvs = .29) {
    const s = Math.sin(a), c = Math.cos(a), P = (r, u, f) => [x + r * c + f * s, y + u, z - r * s + f * c], W = w / 2, D = d / 2;
    const face = (p, q, r, t, uw, uh) => this.quad(p, q, r, t, col, l, [0, 0, uw * uvs, 0, uw * uvs, uh * uvs, 0, uh * uvs]);
    face(P(-W, 0, D), P(W, 0, D), P(W, h, D), P(-W, h, D), w, h); face(P(W, 0, -D), P(-W, 0, -D), P(-W, h, -D), P(W, h, -D), w, h);
    face(P(W, 0, D), P(W, 0, -D), P(W, h, -D), P(W, h, D), d, h); face(P(-W, 0, -D), P(-W, 0, D), P(-W, h, D), P(-W, h, -D), d, h);
    face(P(-W, h, D), P(W, h, D), P(W, h, -D), P(-W, h, -D), w, d); if (y > .5) face(P(-W, 0, -D), P(W, 0, -D), P(W, 0, D), P(-W, 0, D), w, d);
  }
  // Surface of revolution: prof = [[radius, y], ...]
  lathe(x, y, z, prof, seg, col, l = 0) {
    for (let k = 0; k < prof.length - 1; k++) for (let i = 0; i < seg; i++) {
      const a = i / seg * 6.28319, b = (i + 1) / seg * 6.28319, [r0, y0] = prof[k], [r1, y1] = prof[k + 1], dy = y1 - y0, dr = r1 - r0, m = Math.hypot(dy, dr) || 1, ny = -dr / m, nr = dy / m;
      const V = (r, yy, t) => this.vert(x + Math.sin(t) * r, y + yy, z + Math.cos(t) * r, Math.sin(t) * nr, ny, Math.cos(t) * nr, col, t * .3, yy * .1, l);
      const q = V(r0, y0, a); V(r0, y0, b); V(r1, y1, b); V(r1, y1, a); this.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
    }
  }
  build() {
    const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('color', F(this.c, 3)); g.setAttribute('fuv', F(this.f, 3));
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1)); g.computeBoundingSphere(); return g;
  }
}
