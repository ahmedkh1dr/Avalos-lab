// Real footprints -> 3D buildings. Kinds match tools/build_map.py.
import * as THREE from 'three';
import { L, FACADE } from './textures.js';
import { rng } from '../core/util.js';
export const KIND = { HUT: 0, VILLA: 1, VILLA_MOD: 2, APT: 3, MALL: 4, OFFICE: 5, MOSQUE: 6, SCHOOL: 7, INDUST: 8 };

const hex = (h) => new THREE.Color(h).toArray();
const CREAM = ['#e8d9bb', '#e2cfa8', '#efe4cd', '#dcc59c', '#ead8c0', '#d9bf97', '#f0e8d8'].map(hex);
const APT = ['#e3cfa9', '#d8c096', '#e9dcc4', '#cfb48a', '#e6d3b8', '#dcc7ae', '#c9a983', '#ece2d0'].map(hex);
const WHITE = ['#f3f0ea', '#eae6de', '#e2ddd2', '#d9d4c8'].map(hex);
const TRIM = hex('#efe6d3'), CONC = hex('#b8b1a4'), ROOFC = hex('#c9bfac'), ONE = [1, 1, 1], TANK = [hex('#e9e9e6'), hex('#4a7fa8'), hex('#c9c5bb')];

const shapeTris = (pts) => THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);

export function addBuilding(m, b, ox, oz, terrain) {
  const [kind, H, seed, flat, named] = b, r = rng(seed), n = flat.length / 2, P = [];
  for (let i = 0; i < n; i++) P.push([flat[i * 2], flat[i * 2 + 1]]);
  let lo = 1e9, hi = -1e9, cx = 0, cz = 0; for (const p of P) { const h = terrain.height(ox + p[0], oz + p[1]); lo = Math.min(lo, h); hi = Math.max(hi, h); cx += p[0] / n; cz += p[1] / n; }
  // P is ordered so that the outside is on the right of each edge in (x, z)
  const base = lo - .4, y0 = hi + .15, top = y0 + H, pick = (a) => a[(r() * a.length) | 0];
  const edges = P.map((p, i) => { const q = P[(i + 1) % n], dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz) || 1; return { p, q, len, dx: dx / len, dz: dz / len, nx: dz / len, nz: -dx / len }; });
  const main = edges.reduce((a, e) => (e.len > a.len ? e : a)), area = Math.abs(P.reduce((s, p, i) => { const q = P[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const wall = (e, ya, yb, layer, col, fh = FACADE.floor, bw = FACADE.bay, out = 0) => {
    const a = [e.p[0] + e.nx * out, e.p[1] + e.nz * out], c = [e.q[0] + e.nx * out, e.q[1] + e.nz * out], bays = Math.max(1, Math.round(e.len / bw)), u0 = (e.off ??= (r() * 4) | 0) / 4, u1 = u0 + bays / 4, v1 = Math.max(1, Math.round((yb - ya) / fh)) / 4;
    m.quad([c[0], ya, c[1]], [a[0], ya, a[1]], [a[0], yb, a[1]], [c[0], yb, c[1]], col, layer, [u1, 0, u0, 0, u0, v1, u1, v1]);
  };
  const plain = (e, ya, yb, col, layer = L.STUCCO, out = 0) => { const a = [e.p[0] + e.nx * out, e.p[1] + e.nz * out], c = [e.q[0] + e.nx * out, e.q[1] + e.nz * out], k = .15; m.quad([c[0], ya, c[1]], [a[0], ya, a[1]], [a[0], yb, a[1]], [c[0], yb, c[1]], col, layer, [e.len * k, ya * k, 0, ya * k, 0, yb * k, e.len * k, yb * k]); };
  const inset = (d) => P.map((p, i) => { const a = edges[(i + n - 1) % n], c = edges[i], k = 1 + a.nx * c.nx + a.nz * c.nz, s = Math.abs(k) < .2 ? 1 : 1 / k; return [p[0] - (a.nx + c.nx) * d * s, p[1] - (a.nz + c.nz) * d * s]; });
  const cap = (pts, y, col, layer, k = .12) => { for (const t of shapeTris(pts)) { const [a, b2, c] = t.map(i => pts[i]), cr = (b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0]), v = cr > 0 ? [a, c, b2] : [a, b2, c]; m.tri([v[0][0], y, v[0][1]], [v[1][0], y, v[1][1]], [v[2][0], y, v[2][1]], col, layer, v.flatMap(p => [p[0] * k, p[1] * k])); } };
  const flatRoof = (col, para = .9) => {
    const I = inset(.22); cap(I, top, ROOFC, L.ROOF);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = P[i], b2 = P[j], c = I[j], d = I[i], t = top + para; plain(edges[i], top, t, col); m.quad([d[0], top, d[1]], [c[0], top, c[1]], [c[0], t, c[1]], [d[0], t, d[1]], col); m.quad([a[0], t, a[1]], [d[0], t, d[1]], [c[0], t, c[1]], [b2[0], t, b2[1]], TRIM); }
  };
  const skirt = (col, layer = L.STUCCO) => { for (const e of edges) plain(e, base, y0, col, layer); };
  const inside = (x, z) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
  const ang = Math.atan2(main.dx, main.dz);
  const roofStuff = (count, col) => {
    if (inside(cx, cz) && area > 90) m.box(cx, top, cz, ang, 3.4, 2.7, 4.6, col);
    for (let k = 0; k < count; k++) { const e = edges[(r() * n) | 0], t = .15 + r() * .7, d = 2 + r() * 2.5, x = e.p[0] + e.dx * e.len * t - e.nx * d, z = e.p[1] + e.dz * e.len * t - e.nz * d; if (!inside(x, z)) continue; if (r() < .6) m.lathe(x, top + .5, z, [[.62, 0], [.62, 1.3], [.3, 1.55], [0, 1.6]], 7, pick(TANK)); else m.box(x, top, z, ang, 1, .8, .9, TANK[2]); }
  };

  if (kind === KIND.HUT) { const c = pick(CREAM); skirt(c); for (const e of edges) plain(e, y0, top, c); flatRoof(c, .3); }
  else if (kind === KIND.VILLA || kind === KIND.VILLA_MOD) {
    const mod = kind === KIND.VILLA_MOD, c = pick(mod ? WHITE : CREAM), lay = mod ? L.MODERN : L.VILLA; skirt(TRIM, L.STONE);
    for (const e of edges) e.len > 2.6 ? wall(e, y0, top, lay, c) : plain(e, y0, top, c);
    if (!mod) for (const e of edges) plain(e, y0, y0 + .7, TRIM, L.STONE, .06);
    if (!mod && n === 4 && r() < .72) { // hipped clay-tile roof
      const o = inset(-.65), e0 = Math.hypot(o[1][0] - o[0][0], o[1][1] - o[0][1]), e1 = Math.hypot(o[2][0] - o[1][0], o[2][1] - o[1][1]), s = e0 >= e1 ? 0 : 1, Q = [0, 1, 2, 3].map(i => o[(i + s) % 4]), W = Math.min(e0, e1), LL = Math.max(e0, e1), rh = W * .24, f = Math.min(.5, W / 2 / LL);
      const mid = (a, b2) => [(a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2], A = mid(Q[0], Q[3]), B = mid(Q[1], Q[2]), R0 = [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f], R1 = [B[0] + (A[0] - B[0]) * f, B[1] + (A[1] - B[1]) * f], v = (p, y) => [p[0], y, p[1]], k = .16, sl = W * .55 * k, ye = top + .1, yr = ye + rh;
      m.quad(v(Q[1], ye), v(Q[0], ye), v(R0, yr), v(R1, yr), ONE, L.TILE, [LL * k, 0, 0, 0, W / 2 * k, sl, (LL - W / 2) * k, sl]); m.quad(v(Q[3], ye), v(Q[2], ye), v(R1, yr), v(R0, yr), ONE, L.TILE, [LL * k, 0, 0, 0, W / 2 * k, sl, (LL - W / 2) * k, sl]);
      m.tri(v(Q[0], ye), v(Q[3], ye), v(R0, yr), ONE, L.TILE, [0, 0, W * k, 0, W / 2 * k, sl]); m.tri(v(Q[2], ye), v(Q[1], ye), v(R1, yr), ONE, L.TILE, [0, 0, W * k, 0, W / 2 * k, sl]);
      for (let i = 0; i < 4; i++) { const a = o[i], b2 = o[(i + 1) % 4]; m.quad(v(b2, ye - .22), v(a, ye - .22), v(a, ye), v(b2, ye), TRIM); m.quad(v(P[i], top - .02), v(a, ye - .22), v(b2, ye - .22), v(P[(i + 1) % 4], top - .02), TRIM); }
    } else { flatRoof(c, .8); roofStuff(1, c); }
    const e = main, w = Math.min(5.5, e.len * .42), t = .25 + r() * .5, px = e.p[0] + e.dx * e.len * t, pz = e.p[1] + e.dz * e.len * t;
    if (e.len > 7) {
      if (mod) m.box(px + e.nx * .7, y0 + 3.3, pz + e.nz * .7, ang, 1.5, Math.max(2.6, H - 3.1), w, r() < .5 ? hex('#8a6f52') : TRIM, r() < .5 ? L.STONE : L.STUCCO);
      else { m.box(px + e.nx * 1.1, y0 + 2.9, pz + e.nz * 1.1, ang, 2.2, .35, w, TRIM); m.box(px + e.nx * 2.1, y0 + 3.25, pz + e.nz * 2.1, ang, .12, .8, w, TRIM); for (const s of [-1, 1]) m.box(px + e.nx * 2 + e.dx * s * (w / 2 - .2), y0 - .6, pz + e.nz * 2 + e.dz * s * (w / 2 - .2), ang, .32, 3.5, .32, TRIM); }
    }
  } else if (kind === KIND.APT) {
    const c = pick(APT), lay = L.APT_A + ((r() * 3) | 0), g = y0 + 3.4; skirt(TRIM, L.STONE);
    const shops = r() < .16;
    for (const e of edges) {
      if (e.len < 2.6) { plain(e, y0, top, c); continue; }
      if (shops && e === main) wall(e, y0, g, L.SHOP, ONE, 3.4, 4.2); else { wall(e, y0, g, lay, c, 3.4); plain(e, y0 - .2, y0 + 1, TRIM, L.STONE, .05); }
      wall(e, g, top, lay, c);
      if (e.len > 9) { // stacked balconies
        const k = Math.max(1, Math.round(e.len / 11)), fl = Math.max(1, Math.round((top - g) / FACADE.floor));
        for (let i = 0; i < k; i++) { const t = (i + .5) / k, w = 3.3, x = e.p[0] + e.dx * e.len * t, z = e.p[1] + e.dz * e.len * t, d = 1.25, A = [x - e.dx * w / 2, z - e.dz * w / 2], B = [x + e.dx * w / 2, z + e.dz * w / 2], ax = A[0] + e.nx * d, az = A[1] + e.nz * d, bx = B[0] + e.nx * d, bz = B[1] + e.nz * d, u = i / 4, v = fl / 4;
          m.quad([bx, g, bz], [ax, g, az], [ax, top, az], [bx, top, bz], c, L.BALCONY, [u + .25, 0, u, 0, u, v, u + .25, v]);
          m.quad([ax, g, az], [A[0], g, A[1]], [A[0], top, A[1]], [ax, top, az], c, L.BALCONY, [.1, 0, .02, 0, .02, v, .1, v]); m.quad([B[0], g, B[1]], [bx, g, bz], [bx, top, bz], [B[0], top, B[1]], c, L.BALCONY, [.1, 0, .02, 0, .02, v, .1, v]);
          m.quad([ax, top, az], [A[0], top, A[1]], [B[0], top, B[1]], [bx, top, bz], TRIM); m.quad([A[0], g, A[1]], [ax, g, az], [bx, g, bz], [B[0], g, B[1]], TRIM); }
      }
    }
    flatRoof(c, 1); roofStuff(4, c);
  } else if (kind === KIND.OFFICE) {
    skirt(CONC, L.STONE); for (const e of edges) { e.len > 2 ? wall(e, y0, y0 + 4.2, L.SHOP, ONE, 4.2, 4.2) : plain(e, y0, y0 + 4.2, TRIM); wall(e, y0 + 4.2, top, L.OFFICE, ONE, 3.7, 3.6); } flatRoof(TRIM, 1.2); roofStuff(2, CONC);
    for (const e of edges) plain(e, y0 + 4, y0 + 4.7, TRIM, L.PANEL, .25);
  } else if (kind === KIND.MALL) {
    const st = named?.style, c = st === 'club' ? hex('#e6d4b0') : pick(WHITE);
    skirt(CONC, L.STONE);
    for (const e of edges) {
      if (st === 'hyper') { plain(e, y0, y0 + 5, ONE, L.STONE); if (e.len > 8) wall(e, y0, y0 + 4.6, L.SHOP, ONE, 4.6, 5.5, .05); plain(e, y0 + 5, top, ONE, L.PANEL); plain(e, top - 3.4, top - 1.6, hex('#274b86'), L.STUCCO, .12); plain(e, y0 + 4.7, y0 + 5.3, hex('#d9d9d6'), L.PANEL, .9); }
      else if (e.len < 2.6) plain(e, y0, top, c);
      else { wall(e, y0, y0 + 4.2, L.SHOP, ONE, 4.2, 4.6); wall(e, y0 + 4.2, top, st === 'club' ? L.VILLA : L.MALL, st === 'club' ? c : ONE, 4, 4.4); plain(e, y0 + 4, y0 + 4.9, c, L.PANEL, .3); }
    }
    flatRoof(st === 'hyper' ? ONE : c, 1.3);
    if (area > 900) for (let k = 0; k < Math.min(26, area / 260); k++) { const x = cx + (r() - .5) * Math.sqrt(area) * .9, z = cz + (r() - .5) * Math.sqrt(area) * .9; if (inside(x, z)) m.box(x, top, z, ang, 2.4, 1.7, 3.2, CONC, L.METAL); }
  } else if (kind === KIND.MOSQUE) {
    const c = hex('#eadcbc'); skirt(c, L.STONE); for (const e of edges) e.len > 3 ? wall(e, y0, top, L.MASHRABIYA, c, 4.6, 4.2) : plain(e, y0, top, c, L.STONE); flatRoof(c, 1.1);
    const R = Math.min(7, Math.sqrt(area) * .24), dome = (x, y, z, R, col) => m.lathe(x, y, z, [[R * 1.04, 0], [R * 1.04, R * .35], [R, R * .36], [R * 1.03, R * .7], [R * .93, R * 1.05], [R * .7, R * 1.4], [R * .36, R * 1.66], [.08, R * 1.8], [.05, R * 1.8 + 1.4], [0, R * 1.8 + 1.5]], 20, col, L.STUCCO);
    dome(cx, top, cz, R, hex('#d8d3c4'));
    const p = P[(r() * n) | 0], x = p[0] + (cx - p[0]) * .16, z = p[1] + (cz - p[1]) * .16, mh = 27;
    m.box(x, base, z, ang, 3.4, top - base + 4, 3.4, c, L.STONE); m.lathe(x, top + 4, z, [[1.55, 0], [1.45, mh * .35], [2.3, mh * .37], [2.3, mh * .4], [1.15, mh * .4], [1.05, mh * .62], [1.7, mh * .64], [1.7, mh * .67], [.8, mh * .67], [.8, mh * .78], [1.05, mh * .84], [.7, mh * .92], [.06, mh], [.05, mh + 1.6], [0, mh + 1.7]], 12, c, L.STUCCO);
  } else if (kind === KIND.SCHOOL) { const c = pick(CREAM); skirt(TRIM, L.STONE); for (const e of edges) e.len > 2.6 ? wall(e, y0, top, L.SCHOOL, c, 3.8, 4) : plain(e, y0, top, c); flatRoof(c, 1); roofStuff(2, c); }
  else { const c = pick(WHITE); skirt(CONC); for (const e of edges) plain(e, y0, top, c, L.METAL); flatRoof(c, .5); }
  return { y0, top, edges, main, cx, cz, H };
}
