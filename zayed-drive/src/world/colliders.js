// Spatial hash of wall segments and round posts, filled and emptied per chunk.
const CELL = 16;
export class Colliders {
  constructor() { this.cells = new Map(); }
  key(i, j) { return i * 100003 + j; }
  _add(o, x0, z0, x1, z1, list) { for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = this.key(i, j); let c = this.cells.get(k); if (!c) this.cells.set(k, c = []); c.push(o); list.push([k, o]); } }
  segment(list, x1, z1, x2, z2, base = -1e9, top = 1e9, solid = false) { this._add({ t: 0, x1, z1, x2, z2, base, top, solid }, Math.min(x1, x2), Math.min(z1, z2), Math.max(x1, x2), Math.max(z1, z2), list); }
  circle(list, x, z, r, base = -1e9, top = 1e9) { this._add({ t: 1, x, z, r, base, top }, x - r, z - r, x + r, z + r, list); }
  box(list, x, z, a, w, d) { const s = Math.sin(a), c = Math.cos(a), P = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([r, f]) => [x + r * c + f * s, z - r * s + f * c]); P.forEach((p, i) => { const n = P[(i + 1) % 4]; this.segment(list, p[0], p[1], n[0], n[1]); }); }
  // 0..1: how far a line from (x0,z0) to (x1,z1) gets before a building blocks it
  sight(x0, z0, x1, z1) { const S = (this.tmp ??= new Set()); this.query((x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2 + .5, S); let best = 1; const dx = x1 - x0, dz = z1 - z0; for (const o of S) { if (!o.solid) continue; const ex = o.x2 - o.x1, ez = o.z2 - o.z1, d = dx * ez - dz * ex; if (Math.abs(d) < 1e-9) continue; const t = ((o.x1 - x0) * ez - (o.z1 - z0) * ex) / d, u = ((o.x1 - x0) * dz - (o.z1 - z0) * dx) / d; if (t > 0 && t < best && u >= 0 && u <= 1) best = t; } return best; }
  remove(list) { for (const [k, o] of list) { const c = this.cells.get(k); if (!c) continue; const i = c.indexOf(o); if (i >= 0) { c[i] = c[c.length - 1]; c.pop(); } if (!c.length) this.cells.delete(k); } }
  query(x, z, r, out) { out.clear(); for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) { const c = this.cells.get(this.key(i, j)); if (c) for (const o of c) out.add(o); } return out; }
}
