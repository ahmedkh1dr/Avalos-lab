// Fast lookups on the road network: am I on tarmac, which street is this, which district?
const CELL = 60;
export class RoadIndex {
  constructor(data) {
    this.cells = new Map(); this.data = data;
    this.lots = (data.parking || []).map(p => { const X = p.filter((_, i) => !(i % 2)), Z = p.filter((_, i) => i % 2); return { p, x0: Math.min(...X), x1: Math.max(...X), z0: Math.min(...Z), z1: Math.max(...Z) }; });
    this.roads = data.roads.map(([c, w, oneway, en, ar, p]) => ({ cls: data.roadClasses[c], w, oneway, en, ar, p }));
    this.roads.forEach((r, ri) => { for (let i = 0; i + 3 < r.p.length; i += 2) { const [x1, z1, x2, z2] = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]], n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 30) || 1, seen = new Set(); for (let k = 0; k <= n; k++) { const cx = x1 + (x2 - x1) * k / n, cz = z1 + (z2 - z1) * k / n; for (const dx of [-14, 14]) for (const dz of [-14, 14]) { const key = this.key(cx + dx, cz + dz); if (seen.has(key)) continue; seen.add(key); let c = this.cells.get(key); if (!c) this.cells.set(key, c = []); c.push(x1, z1, x2, z2, r.w / 2, ri); } } } });
  }
  key(x, z) { return Math.floor(x / CELL) * 100003 + Math.floor(z / CELL); }
  static dist(x, z, c, i) { const dx = c[i + 2] - c[i], dz = c[i + 3] - c[i + 1], t = Math.max(0, Math.min(1, ((x - c[i]) * dx + (z - c[i + 1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - c[i] - dx * t, z - c[i + 1] - dz * t); }
  inLot(x, z) { for (const L of this.lots) { if (x < L.x0 || x > L.x1 || z < L.z0 || z > L.z1) continue; const p = L.p; let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; if (c) return true; } return false; }
  onRoad(x, z) { return this.inLot(x, z) || this.onLane(x, z); }
  onLane(x, z) { const c = this.cells.get(this.key(x, z)); if (c) for (let i = 0; i < c.length; i += 6) if (RoadIndex.dist(x, z, c, i) < c[i + 4]) return true; return false; }
  nearest(x, z, r = 30, named = false) {
    let best = null; const n = Math.ceil(r / CELL); for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) { const c = this.cells.get(this.key(x + a * CELL, z + b * CELL)); if (c) for (let i = 0; i < c.length; i += 6) { if (named && !this.roads[c[i + 5]].en && !this.roads[c[i + 5]].ar) continue; const d = RoadIndex.dist(x, z, c, i); if (d < r && (!best || d < best.d)) best = { d, road: this.roads[c[i + 5]], x1: c[i], z1: c[i + 1], x2: c[i + 2], z2: c[i + 3] }; } }
    return best;
  }
  district(x, z) { for (const d of this.data.districts) { const p = d.p; let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; if (c) return d; } return null; }
}
