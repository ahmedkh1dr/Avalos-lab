// Streams the city in 400 m chunks around the player.
import * as THREE from 'three';
import { Terrain } from './terrain.js';
import { createMaterials } from './materials.js';
import { buildGround } from './ground.js';
import { addBuilding } from './buildings.js';
import { MeshBuilder } from './meshbuilder.js';
import { Colliders } from './colliders.js';
import { Props } from './props.js';
import { RoadIndex } from './roads.js';
import { L, tex } from './textures.js';
import { q, KERB } from '../core/config.js';

const col = (h) => new THREE.Color(h).toArray(), WALL = [col('#e4d3b0'), col('#dcc9a4'), col('#e9ddc6')], STEEL = col('#8d9296'), CONC = col('#bdb7aa'), BLUE = col('#1d4f91');
const SIGNBG = ['#16324f', '#7c1d1d', '#1f4d36', '#2a2a2e', '#f2efe6', '#5a3a14', '#0f5f66'];

export class World {
  static async load(base, scene, renderer, progress) {
    const [data, h] = await Promise.all([fetch(base + 'world.json').then(r => r.json()), fetch(base + 'height.bin').then(r => r.arrayBuffer())]);
    progress?.(.3); return new World(base, scene, renderer, data, h);
  }
  constructor(base, scene, renderer, data, h) {
    this.base = base; this.scene = scene; this.data = data; this.terrain = new Terrain(data.grid, h); this.mat = createMaterials(renderer); this.colliders = new Colliders(); this.props = new Props(scene, this.terrain); this.roads = new RoadIndex(data);
    this.exists = new Set(data.chunks); this.chunks = new Map(); this.jobs = []; this.loading = 0;
    // sort global objects into chunks
    this.extra = new Map(); const bin = (x, z, t, o) => { const k = `${Math.floor(x / data.chunk)}_${Math.floor(z / data.chunk)}`; if (!this.extra.has(k)) this.extra.set(k, []); this.extra.get(k).push([t, o]); };
    for (const g of data.gates) bin(g.x, g.z, 'gate', g); for (const s of data.roadSigns) bin(s.x, s.z, s.k, s); for (const e of data.ends) bin(e[0], e[1], 'end', e);
    for (const line of data.monorail) { let carry = 0; for (let i = 0; i + 3 < line.length; i += 2) { const [x1, z1, x2, z2] = line.slice(i, i + 4), len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(len / 25)); for (let k = 0; k < n; k++) { const a = k / n, b = (k + 1) / n; carry += len / n; const pillar = carry > 24; if (pillar) carry = 0; bin(x1 + (x2 - x1) * a, z1 + (z2 - z1) * a, 'mono', { a: [x1 + (x2 - x1) * a, z1 + (z2 - z1) * a], b: [x1 + (x2 - x1) * b, z1 + (z2 - z1) * b], pillar }); } } }
    this.farTerrain(); this.bridges();
  }
  // Coarse terrain under everything so the horizon is never empty
  farTerrain() {
    const t = this.terrain, st = 6, nx = Math.floor((t.nx - 1) / st), nz = Math.floor((t.nz - 1) / st), g = new THREE.PlaneGeometry(1, 1, nx, nz), p = g.attributes.position;
    for (let j = 0, k = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, k++) { const x = t.x0 + i * st * t.cell, z = t.z0 + j * st * t.cell; let m = 1e9; for (let a = -st; a <= st; a += 2) for (let b = -st; b <= st; b += 2) m = Math.min(m, t.at(i * st + a, j * st + b)); p.setXYZ(k, x, m - .6, z); }
    g.computeVertexNormals(); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x9c8967, roughness: 1 })); m.frustumCulled = false; this.scene.add(m);
  }
  bridges() {
    this.decks = this.data.bridges.map(b => ({ ...b, pts: b.pts.map(([x, z, o]) => [x, z, this.terrain.height(x, z) + o + .05, o]) }));
    const m = new MeshBuilder(); this.bridgeCol = [];
    for (const d of this.decks) for (let i = 0; i + 1 < d.pts.length; i++) {
      const [x1, z1, y1, o1] = d.pts[i], [x2, z2, y2, o2] = d.pts[i + 1], len = Math.hypot(x2 - x1, z2 - z1), nrm = (k) => { const a = d.pts[Math.max(0, k - 1)], b = d.pts[Math.min(d.pts.length - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l * d.w / 2, -(b[0] - a[0]) / l * d.w / 2]; }, n1 = nrm(i), n2 = nrm(i + 1), mid = (i + .5) / (d.pts.length - 1), span = mid > d.a && mid < d.b;
      const A = [x1 + n1[0], y1, z1 + n1[1]], B = [x2 + n2[0], y2, z2 + n2[1]], C = [x2 - n2[0], y2, z2 - n2[1]], D = [x1 - n1[0], y1, z1 - n1[1]], dn = (p, v) => [p[0], p[1] + v, p[2]], g1 = span ? -1.3 : -o1 - 1.2, g2 = span ? -1.3 : -o2 - 1.2; m.quad(D, C, B, A, [.13, .13, .13], L.STUCCO);
      for (const [p, r, s] of [[B, A, 1], [D, C, 0]]) { const lp = s ? g2 : g1, lr = s ? g1 : g2; m.quad(dn(p, lp), dn(r, lr), dn(r, .9), dn(p, .9), CONC); m.quad(dn(r, 0), dn(p, 0), dn(p, .9), dn(r, .9), CONC); if (Math.max(o1, o2) > .9) { this.colliders.segment(this.bridgeCol, p[0], p[2], r[0], r[2], Math.min(y1, y2) - 1.2, Math.max(y1, y2) + 1); if (!span) this.colliders.segment(this.bridgeCol, p[0], p[2], r[0], r[2], -1e9, Math.min(y1, y2) - 1.2); } }
      if (span) { m.quad(dn(A, -1.3), dn(B, -1.3), dn(C, -1.3), dn(D, -1.3), CONC); if (i % 4 === 0) { const h = Math.atan2(x2 - x1, z2 - z1), ty = this.terrain.height(x1, z1); m.box(x1, ty - .5, z1, h, 1.6, y1 - ty - .8, 1.2, CONC, L.STUCCO); this.colliders.circle(this.bridgeCol, x1, z1, .9, -1e9, y1 - 1.5); } }
    }
    if (m.i.length) { const mesh = new THREE.Mesh(m.build(), this.mat.facade); mesh.castShadow = mesh.receiveShadow = true; this.scene.add(mesh); }
  }
  // Height of whatever a wheel at (x, z) would rest on, given its current height
  groundAt(x, z, y) {
    let h = this.terrain.height(x, z), road = this.roads.onRoad(x, z), type = road ? 0 : 1; if (!road) h += KERB;
    for (const d of this.decks) for (let i = 0; i + 1 < d.pts.length; i++) { const a = d.pts[i], b = d.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; if (t < 0 || t > 1) continue; const off = Math.abs((x - a[0]) * dz - (z - a[1]) * dx) / Math.sqrt(l2); if (off > d.w / 2) continue; const yy = a[2] + (b[2] - a[2]) * t; if (yy > h && y > yy - 1.2) { h = yy; type = 0; } }
    this.hitType = type; return h;
  }
  // One chunk's two files, either loose (data/chunks) or from a pack made by tools/pack.mjs
  async chunkFiles(k) {
    const P = this.data.packSize, get = async (f) => { const r = await fetch(this.base + f); if (!r.ok) throw Error(`${f}: ${r.status}`); return r; };
    if (!P) return Promise.all([get(`chunks/${k}.bin`).then(r => r.arrayBuffer()), get(`chunks/${k}.json`).then(r => r.json())]);
    const g = k.split('_').map(v => Math.floor(v / P)).join('_'); this.packs ??= new Map(); if (!this.packs.has(g)) { const p = get(`pack_${g}.bin`).then(r => r.arrayBuffer()).then(b => { const n = new DataView(b).getUint32(0, true); return { b, o: 4 + n, head: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) }; }); p.catch(() => this.packs.delete(g)); this.packs.set(g, p); }
    const { b, o, head } = await this.packs.get(g), [s, l, js, jl] = head[k]; return [b.slice(o + s, o + s + l), JSON.parse(new TextDecoder().decode(new Uint8Array(b, o + js, jl)))];
  }
  async fetchChunk(k) {
    const c = { k, state: 'loading', col: [], meshes: [] }; this.chunks.set(k, c); this.loading++;
    try { const [bin, js] = await this.chunkFiles(k); if (this.chunks.get(k) === c) { c.job = this.build(c, bin, js); this.jobs.push(c); } }
    catch (e) { console.warn('chunk failed', k, e); setTimeout(() => this.chunks.delete(k), 3000); } finally { this.loading--; }
  }
  *build(c, bin, js) {
    const [cx, cz] = c.k.split('_').map(Number), S = this.data.chunk, ox = cx * S, oz = cz * S, add = (g, m, cast) => { if (!g) return null; const o = new THREE.Mesh(g, m); o.position.set(ox, 0, oz); o.castShadow = cast; o.receiveShadow = true; o.matrixAutoUpdate = false; o.updateMatrix(); this.scene.add(o); c.meshes.push(o); return o; };
    const g = buildGround(bin, ox, oz, this.terrain); add(g.ground, this.mat.ground, false); add(g.kerb, this.mat.kerb, false); add(g.paint, this.mat.paint, false); yield;
    const m = new MeshBuilder(), info = [], signs = [];
    for (let i = 0; i < js.buildings.length; i++) {
      const b = js.buildings[i], f = addBuilding(m, b, ox, oz, this.terrain); info.push(f);
      for (const e of f.edges) this.colliders.segment(c.col, ox + e.p[0], oz + e.p[1], ox + e.q[0], oz + e.q[1], -1e9, 1e9, true);
      if (b[4]) { // big rooftop name, on the wall that faces the nearest road
        let best = null; for (const e of f.edges) { if (e.len < 9) continue; const x = (e.p[0] + e.q[0]) / 2, z = (e.p[1] + e.q[1]) / 2, r = this.roads.nearest(ox + x + e.nx * 8, oz + z + e.nz * 8, 120), d = (r?.d ?? 130) - e.len * .6; if (!best || d < best.d) best = { d, e, x, z }; }
        for (const { e, x, z } of best ? [best, ...f.edges.filter(e => e !== best.e && e.len > 24).slice(0, 2).map(e => ({ e, x: (e.p[0] + e.q[0]) / 2, z: (e.p[1] + e.q[1]) / 2 }))] : []) { const h = Math.min(3.4, e.len * .75 / 8 * 1.25); signs.push({ t: b[4].name, bg: b[4].style === 'hyper' ? '#274b86' : '#2b2723', fg: '#ffffff', x: x + e.nx * .3, y: f.top - (b[4].style === 'hyper' ? 4.2 : 1.6), z: z + e.nz * .3, a: Math.atan2(e.nx, e.nz), w: h * 8, h }); }
      }
      if (i % 40 === 39) yield;
    }
    for (const [bi, x, z, y, a, w, t, s] of js.signs) signs.push({ t, bg: SIGNBG[s], fg: s === 4 ? '#222' : '#fff', x, y: info[bi].y0 + y, z, a, w, h: w / 8 });
    yield;
    const H = (x, z) => this.terrain.height(ox + x, oz + z);
    for (const [x1, z1, x2, z2] of js.walls) { const y1 = H(x1, z1), y2 = H(x2, z2), l = Math.hypot(x2 - x1, z2 - z1), nx = (z2 - z1) / l * .13, nz = -(x2 - x1) / l * .13, k = .15 * l, t = 2.45, w = WALL[(cx * 3 + cz) % 3 + (((cx * 3 + cz) % 3) < 0 ? 3 : 0)], A = [x1 + nx, z1 + nz], B = [x2 + nx, z2 + nz], C = [x2 - nx, z2 - nz], D = [x1 - nx, z1 - nz], uv = [0, 0, k, 0, k, .4, 0, .4];
      m.quad([B[0], y2 - .5, B[1]], [A[0], y1 - .5, A[1]], [A[0], y1 + t, A[1]], [B[0], y2 + t, B[1]], w, 0, uv); m.quad([D[0], y1 - .5, D[1]], [C[0], y2 - .5, C[1]], [C[0], y2 + t, C[1]], [D[0], y1 + t, D[1]], w, 0, uv); m.quad([A[0], y1 + t, A[1]], [D[0], y1 + t, D[1]], [C[0], y2 + t, C[1]], [B[0], y2 + t, B[1]], [.95, .9, .8], 0); m.box(x1, y1 - .4, z1, Math.atan2(x2 - x1, z2 - z1), .42, t + .65, .42, w, L.STONE); this.colliders.segment(c.col, ox + x1, oz + z1, ox + x2, oz + z2); }
    for (const [t, o] of this.extra.get(c.k) || []) this.extraObject(t, o, m, signs, c, ox, oz);
    yield; const fm = add(m.i.length ? m.build() : null, this.mat.facade, true); yield;
    if (signs.length) this.signMesh(signs, add, c); this.props.addChunk(c.k, js.props, ox, oz, this.colliders, c.col); c.state = 'ready';
  }
  extraObject(t, o, m, signs, c, ox, oz) {
    const H = (x, z) => this.terrain.height(x, z);
    if (t === 'gate') { const s = Math.sin(o.a), k = Math.cos(o.a), y = H(o.x, o.z), rx = -k, rz = s, w = o.w / 2 + 1.4, P = (r, f) => [o.x + rx * r + s * f - ox, o.z + rz * r + k * f - oz];   // r = right of someone entering
      for (const sd of [-1, 1]) { const [x, z] = P(sd * w, 0); m.box(x, y - .4, z, o.a, 1, 5, 1, WALL[2], L.STONE); m.box(x, y + 4.6, z, o.a, 1.25, .25, 1.25, CONC); this.colliders.box(c.col, ox + x, oz + z, o.a, 1, 1); const [bx, bz] = P(sd * (w - .7), -.9); m.box(bx, y + .15, bz, o.a, .3, 1, .3, STEEL); m.box(bx, y + 1, bz, o.a, .09, Math.max(2, o.w / 2 - .4), .09, [.8, .15, .12]); }
      const [gx, gz] = P(w + 2.1, 0); m.box(gx, y - .3, gz, o.a, 2.3, 3.2, 2.3, WALL[0], L.STUCCO); m.box(gx, y + 1.15, gz, o.a, 2.36, 1, 1.5, [.08, .1, .12], L.OFFICE); m.box(gx, y + 2.9, gz, o.a, 3, .22, 3, CONC); this.colliders.box(c.col, ox + gx, oz + gz, o.a, 2.3, 2.3);
      if (o.name) { const [x, z] = P(-w - 2.6, 0), yy = H(x + ox, z + oz); m.box(x, yy - .3, z, o.a, 3.6, 2.4, .5, WALL[2], L.STONE); signs.push({ t: o.name, bg: '#2b2723', fg: '#f3dfae', x: x - s * .27, y: yy + 1.25, z: z - k * .27, a: o.a + Math.PI, w: 3.3, h: .55 }); this.colliders.box(c.col, ox + x, oz + z, o.a, 3.6, .5); } }
    else if (t === 'end') { const [x, z, a, w] = o, y = H(x, z), n = Math.ceil((w + 2) / 2.2), s = Math.sin(a), k = Math.cos(a); for (let i = 0; i < n; i++) { const r = (i - (n - 1) / 2) * 2.2; m.box(x + k * r - ox, y - .1, z - s * r - oz, a, 2.05, 1.05, .55, i % 2 ? [.85, .84, .8] : [.75, .13, .1]); } this.colliders.box(c.col, x, z, a, n * 2.2, .6); }
    else if (t === 'mono') { const y1 = H(...o.a) + 11, y2 = H(...o.b) + 11, dx = o.b[0] - o.a[0], dz = o.b[1] - o.a[1], l = Math.hypot(dx, dz) || 1, nx = dz / l, nz = -dx / l; for (const off of [-2.3, 2.3]) { const e = (p, y, r, v) => [p[0] + nx * (off + r) - ox, y + v, p[1] + nz * (off + r) - oz], q4 = [[-.4, -1.5], [.4, -1.5], [.4, 0], [-.4, 0]]; for (let i = 0; i < 4; i++) { const [a, b] = [q4[i], q4[(i + 1) % 4]]; m.quad(e(o.b, y2, ...a), e(o.a, y1, ...a), e(o.a, y1, ...b), e(o.b, y2, ...b).map(v => v), CONC); m.quad(e(o.a, y1, ...a), e(o.b, y2, ...a), e(o.b, y2, ...b), e(o.a, y1, ...b), CONC); } } if (o.pillar) { const y = H(...o.a), h = Math.atan2(dx, dz); m.box(o.a[0] - ox, y - .5, o.a[1] - oz, h, 1.7, 9.4, 1.5, CONC); m.box(o.a[0] - ox, y + 8.6, o.a[1] - oz, h, 6, 1, 1.5, CONC); this.colliders.circle(c.col, o.a[0], o.a[1], 1); } }
    else if (t === 'plate') { const y = H(o.x, o.z), x = o.x - ox, z = o.z - oz, s = Math.sin(o.a), k = Math.cos(o.a); m.box(x, y, z, o.a, .09, 3.1, .09, STEEL); m.box(x - s * .08, y + 2.3, z - k * .08, o.a, 1.9, .78, .05, BLUE); signs.push({ t: o.t, t2: o.ar, bg: '#1d4f91', fg: '#fff', x: x - s * .115, y: y + 2.69, z: z - k * .115, a: o.a + Math.PI, w: 1.84, h: .72, big: 1 }); this.colliders.circle(c.col, o.x, o.z, .1); }
    else if (t === 'gantry') { const y = H(o.x, o.z), s = Math.sin(o.a), k = Math.cos(o.a), rx = -k, rz = s, w = o.w / 2 + 1, x = o.x + rx * w - ox, z = o.z + rz * w - oz; m.box(x, y - .2, z, o.a, .32, 7.6, .32, STEEL); m.box(x - rx * (w * .75), y + 7, z - rz * (w * .75), o.a, w * 1.5, .24, .24, STEEL); this.colliders.circle(c.col, x + ox, z + oz, .25);
      const n = o.to.length, pw = 4.4; for (let i = 0; i < Math.max(1, n); i++) { const off = w * .72 + (i - (Math.max(1, n) - 1) / 2) * (pw + .2), px = x - rx * off - s * .2, pz = z - rz * off - k * .2, d = o.to[i]; m.box(px, y + 5.7, pz, o.a, pw, 1.9, .06, d ? BLUE : col('#1f5f3a')); signs.push({ t: d ? `${d[0]}  ${d[2]} km` : o.t, t2: d ? d[1] : o.ar, bg: d ? '#1d4f91' : '#1f5f3a', fg: '#fff', x: px - s * .045, y: y + 6.65, z: pz - k * .045, a: o.a + Math.PI, w: pw - .1, h: 1.8, big: 1 }); } }
  }
  signMesh(signs, add, c) {
    // atlas: wide strips (8:1) for shops, 2.5:1 panels for road signs
    const cells = []; let y = 0, x = 0; const W = 1024; for (const s of signs) { const cw = s.big ? 256 : 512, ch = s.big ? 100 : 64; s.cw = cw; s.ch = ch; } signs.sort((a, b) => b.ch - a.ch); let rh = 0; for (const s of signs) { if (x + s.cw > W || (rh && rh !== s.ch)) { x = 0; y += rh; rh = 0; } s.u = x; s.v = y; x += s.cw; rh = s.ch; } y += rh; const Hh = Math.min(4096, THREE.MathUtils.ceilPowerOfTwo(y)), cv = document.createElement('canvas'); cv.width = W; cv.height = Hh; const g = cv.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
    const p = [], n = [], u = [], ix = [], fit = (t, max, size, f) => { do g.font = `700 ${size}px ${f}`; while (g.measureText(t).width > max && --size > 9); }, font = '"Segoe UI",Tahoma,"Noto Sans Arabic",Arial,sans-serif';
    for (const s of signs) {
      g.fillStyle = s.bg; g.fillRect(s.u, s.v, s.cw, s.ch); g.fillStyle = s.fg; const mx = s.u + s.cw / 2; if (s.big) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(s.u + 5, s.v + 5, s.cw - 10, s.ch - 10); if (s.t2) { fit(s.t2, s.cw - 28, 34, font); g.fillText(s.t2, mx, s.v + 33); } fit(s.t, s.cw - 28, s.t2 ? 26 : 34, font); g.fillText(s.t, mx, s.v + (s.t2 ? 70 : 50)); } else { fit(s.t, s.cw - 30, 44, font); g.fillText(s.t, mx, s.v + 34); }
      const sn = Math.sin(s.a), cs = Math.cos(s.a), b = p.length / 3; for (const [r, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { p.push(s.x + cs * r * s.w / 2, s.y + v * s.h / 2, s.z - sn * r * s.w / 2); n.push(sn, 0, cs); u.push((s.u + (r * .5 + .5) * (s.cw - 2) + 1) / W, 1 - (s.v + (.5 - v * .5) * (s.ch - 2) + 1) / Hh); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); ge.setIndex(ix); const mt = this.mat.sign(tex(cv)); mt.emissiveIntensity = .12 + this.mat.night.value * .8; add(ge, mt, false); c.signMat = mt;
  }
  unload(c) { for (const m of c.meshes) { this.scene.remove(m); m.geometry.dispose(); } c.signMat?.map.dispose(); c.signMat?.dispose(); this.colliders.remove(c.col); this.props.removeChunk(c.k); this.chunks.delete(c.k); this.jobs = this.jobs.filter(j => j !== c); }
  update(x, z, budget = 6) {
    const S = this.data.chunk, R = q().view, cx = Math.floor(x / S), cz = Math.floor(z / S), n = Math.ceil(R / S), dist = (i, j) => Math.hypot(Math.max(0, Math.abs((i + .5) * S - x) - S / 2), Math.max(0, Math.abs((j + .5) * S - z) - S / 2));
    if (this.loading < 6) { const want = []; for (let i = cx - n; i <= cx + n; i++) for (let j = cz - n; j <= cz + n; j++) { const k = `${i}_${j}`, d = dist(i, j); if (d < R && this.exists.has(k) && !this.chunks.has(k)) want.push([d, k]); } want.sort((a, b) => a[0] - b[0]); for (const [, k] of want.slice(0, 6 - this.loading)) this.fetchChunk(k); }
    for (const c of [...this.chunks.values()]) { const [i, j] = c.k.split('_').map(Number); if (dist(i, j) > R + 250) this.unload(c); }
    const t0 = performance.now(); while (this.jobs.length && performance.now() - t0 < budget) if (this.jobs[0].job.next().done) this.jobs.shift();
    this.props.update(x, z);
  }
  ready(x, z, r) { const S = this.data.chunk; for (let i = Math.floor((x - r) / S); i <= Math.floor((x + r) / S); i++) for (let j = Math.floor((z - r) / S); j <= Math.floor((z + r) / S); j++) { const k = `${i}_${j}`; if (this.exists.has(k) && this.chunks.get(k)?.state !== 'ready') return false; } return true; }
  setNight(n) { this.mat.night.value = n; this.props.setNight(n); for (const c of this.chunks.values()) if (c.signMat) c.signMat.emissiveIntensity = .12 + n * .8; }
}
