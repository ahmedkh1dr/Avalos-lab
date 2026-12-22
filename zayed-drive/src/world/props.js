// Palms, trees, lamps and parked cars. One instanced mesh per type for the whole city,
// refilled around the player: detailed + shadow-casting nearby, simplified further out.
import * as THREE from 'three';
import { frondTexture, leafTexture, barkTexture, glowTexture, poolTexture } from './textures.js';
import { rng } from '../core/util.js';
import { q, KERB } from '../core/config.js';

function merge(parts) { // parts: [geometry, [r,g,b]] sharing one material
  const P = [], N = [], U = [], C = [], I = [];
  for (const [g, c] of parts) { const b = P.length / 3, p = g.attributes.position.array, n = g.attributes.normal.array, u = g.attributes.uv?.array, own = g.attributes.color?.array; for (let i = 0; i < p.length / 3; i++) { P.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); N.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]); U.push(u ? u[i * 2] : 0, u ? u[i * 2 + 1] : 0); own ? C.push(own[i * 3], own[i * 3 + 1], own[i * 3 + 2]) : C.push(...c); } const ix = g.index ? g.index.array : [...Array(p.length / 3).keys()]; for (const k of ix) I.push(k + b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g;
}
function palmFronds(n, segs) {
  const P = [], N = [], U = [], I = [], r = rng(4), H = 7.2;
  for (let k = 0; k < n; k++) {
    const a = k * 2.39996, up = 1.2 - 1.95 * (k / n), len = 3.1 + r() * .8, w = .5; let x = 0, y = H, z = 0, e = up; const s = Math.sin(a), c = Math.cos(a), b0 = P.length / 3;
    for (let i = 0; i <= segs; i++) { const t = i / segs; for (const sd of [-1, 1]) { P.push(x * s + c * w * sd, y - Math.abs(sd) * .12, x * c - s * w * sd); N.push(s * .35, .9, c * .35); U.push(t, sd * .5 + .5); } const st = len / segs; x += Math.cos(e) * st; y += Math.sin(e) * st; e -= 1.5 / segs; }
    for (let i = 0; i < segs; i++) { const b = b0 + i * 2; I.push(b, b + 1, b + 3, b, b + 3, b + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
}
function leafCards(n, size, rx, ry, cy, seed) {
  const P = [], N = [], U = [], C = [], I = [], r = rng(seed), v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), qn = new THREE.Quaternion();
  for (let k = 0; k < n; k++) {
    const t = Math.acos(1 - 1.75 * (k + .5) / n), f = k * 2.39996; v.set(Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)); const s = size * (.8 + r() * .5), d = .62 + r() * .3;
    qn.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.clone().add(new THREE.Vector3(r() - .5, r() - .5, r() - .5).multiplyScalar(1.1)).normalize()); a.set(s / 2, 0, 0).applyQuaternion(qn); b.set(0, s / 2, 0).applyQuaternion(qn); const o = [v.x * rx * d, cy + v.y * ry * d, v.z * rx * d], i = P.length / 3, sh = .62 + .45 * (v.y * .5 + .5);
    for (const [p, w] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(o[0] + a.x * p + b.x * w, o[1] + a.y * p + b.y * w, o[2] + a.z * p + b.z * w); N.push(v.x, v.y * .8 + .35, v.z); U.push(p * .5 + .5, w * .5 + .5); C.push(sh, sh, sh); } I.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const g = new THREE.BufferGeometry(); for (const [k, d, s] of [['position', P, 3], ['normal', N, 3], ['uv', U, 2], ['color', C, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(d, s)); g.setIndex(I); return g;
}
const cyl = (r0, r1, h, s, y = h / 2) => new THREE.CylinderGeometry(r1, r0, h, s, 1, true).translate(0, y, 0);
const bx = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Generic everyday car: outline extruded across the width, with separate glass. Three body shapes.
function parkedCar(style) {
  const S = [ // [z, y] bonnet..boot profile, metres
    { body: [[-2.2, .35], [-2.25, .7], [-2.1, .95], [-1.35, 1], [1.05, .95], [2.05, .78], [2.2, .6], [2.18, .35]], cab: [[-1.7, .97], [-.95, 1.42], [.25, 1.44], [1.15, .93]] },
    { body: [[-1.9, .35], [-1.95, .75], [-1.88, 1], [.95, .96], [1.75, .8], [1.9, .62], [1.88, .35]], cab: [[-1.9, .98], [-1.6, 1.46], [.1, 1.5], [1.05, .94]] },
    { body: [[-2.2, .45], [-2.25, .9], [-2.2, 1.15], [1, 1.12], [2.05, 1.02], [2.2, .8], [2.18, .45]], cab: [[-2.2, 1.13], [-1.95, 1.72], [.15, 1.74], [1.05, 1.1]] }][style];
  const ex = (pts, w, inn) => { const P = [], I = [], n = pts.length, prev = pts; for (const s of [-1, 1]) for (const p of pts) P.push(s * w * (inn && p[1] > pts[0][1] + .2 ? .8 : 1), p[1], p[0]); for (let i = 0; i < n - 1; i++) I.push(i, i + n, i + n + 1, i, i + n + 1, i + 1); for (let i = 1; i < n - 1; i++) I.push(0, i, i + 1, n, n + i + 1, n + i); let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g = g.toNonIndexed(); g.computeVertexNormals(); return g; };
  const W = style === 2 ? .92 : .86, D = [.05, .05, .055], parts = [[ex(S.body, W), [1, 1, 1]], [ex(S.cab, W * .95, true), D]], top = S.cab[1], t2 = S.cab[2];
  parts.push([bx(W * 1.5, .035, t2[0] - top[0], 0, top[1] + .02, (top[0] + t2[0]) / 2), [1, 1, 1]]);
  for (const s of [-1, 1]) for (const z of [-1.32, 1.32]) { parts.push([new THREE.CylinderGeometry(.32, .32, .22, 12).rotateZ(Math.PI / 2).translate(s * (W - .08), .32, z), [.03, .03, .03]]); parts.push([new THREE.CylinderGeometry(.19, .19, .235, 8).rotateZ(Math.PI / 2).translate(s * (W - .08), .32, z), [.5, .5, .52]]); }
  const f = S.body.at(-2)[0], b = S.body[1][0], hy = style === 2 ? .85 : .66; for (const s of [-1, 1]) { parts.push([bx(.36, .13, .05, s * (W - .22), hy, f - .02), [.85, .87, .9]]); parts.push([bx(.3, .14, .05, s * (W - .2), hy + .12, b + .02), [.5, .02, .02]]); } parts.push([bx(.5, .12, .03, 0, .5, b), [.8, .8, .78]], [bx(W * 1.7, .2, .06, 0, .43, f), D]);
  return merge(parts);
}

const CARCOL = ['#e9e9e7', '#e9e9e7', '#cfd1d2', '#8f9498', '#2b2c2e', '#1b1b1d', '#5b6166', '#7c1f1c', '#23385c', '#c5b79b', '#4a5a4a'].map(c => new THREE.Color(c));

export class Props {
  constructor(scene, terrain) {
    this.scene = scene; this.terrain = terrain; this.last = new THREE.Vector2(1e9, 0); this.dirty = true;
    const frond = frondTexture(), leaf = leafTexture(), bark = barkTexture();
    const leafM = (map, side) => new THREE.MeshStandardMaterial({ map, alphaTest: .38, side: THREE.DoubleSide, roughness: .85, vertexColors: side });
    const mF = leafM(frond, false), mL = leafM(leaf, true), mB = new THREE.MeshStandardMaterial({ map: bark, roughness: 1 }), mC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .25, side: THREE.DoubleSide }), mP = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .3 });
    // keep leaf lighting soft: do not flip normals on back faces
    for (const m of [mF, mL]) m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse*=1.25;'); };
    this.lampHead = new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0xffd9a0, emissiveIntensity: 0 });
    const lampPost = merge([[cyl(.1, .055, 9, 7), [.42, .43, .44]], [new THREE.CylinderGeometry(.05, .05, 2.1, 5).rotateX(Math.PI / 2 - .12).translate(0, 9.08, 1), [.42, .43, .44]], [bx(.34, .34, .34, 0, .17, 0), [.5, .48, .45]]]);
    this.glow = new THREE.PointsMaterial({ map: glowTexture(), size: 5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffcf8a, opacity: 0, sizeAttenuation: true });
    const T = this.types = {
      palm: { far: 750, parts: [[palmFronds(38, 5), mF, true, 1], [cyl(.24, .17, 7.3, 8), mB, true, 1], [palmFronds(13, 3), mF, false, 0], [cyl(.24, .17, 7.3, 4), mB, false, 0]] },
      tree: { far: 650, parts: [[leafCards(52, 2.0, 2.5, 1.9, 4.3, 1), mL, true, 1], [cyl(.2, .12, 3.4, 6), mB, true, 1], [leafCards(13, 3.4, 2.1, 1.6, 4.2, 2), mL, false, 0], [cyl(.2, .12, 3.2, 4), mB, false, 0]] },
      bush: { far: 260, parts: [[leafCards(14, 1.25, 1, .7, .7, 5), mL, true, 1], [leafCards(5, 1.8, .8, .6, .7, 6), mL, false, 0]] },
      shrub: { far: 200, parts: [[leafCards(7, .8, .5, .35, .3, 7), mL, true, 1], [leafCards(3, 1, .4, .3, .3, 8), mL, false, 0]] },
      lamp: { far: 700, parts: [[lampPost, mP, true, 2], [bx(.3, .09, .72, 0, 9.16, 2.1), this.lampHead, false, 2]] },
      car0: { far: 420, parts: [[parkedCar(0), mC, true, 2]] }, car1: { far: 420, parts: [[parkedCar(1), mC, true, 2]] }, car2: { far: 420, parts: [[parkedCar(2), mC, true, 2]] },
    };
    for (const k in T) { T[k].items = new Map(); T[k].mesh = T[k].parts.map(([g, m, sh, lod]) => { const im = this.alloc(g, m, 256); im.castShadow = sh; im.userData.lod = lod; return im; }); }
    // pools of lamplight on the ground
    this.poolMat = new THREE.MeshBasicMaterial({ fog: false, map: poolTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffbf73, opacity: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -20 });
    this.pool = this.alloc(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), this.poolMat, 1500); this.pool.receiveShadow = false; this.pool.renderOrder = 2;
    this.glowGeo = new THREE.BufferGeometry(); this.glowPts = new THREE.Points(this.glowGeo, this.glow); this.glowPts.frustumCulled = false; scene.add(this.glowPts);
  }
  alloc(g, m, n) { const im = new THREE.InstancedMesh(g, m, n); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); im.frustumCulled = false; im.receiveShadow = true; im.count = 0; this.scene.add(im); return im; }
  addChunk(id, props, ox, oz, col, list) {
    for (const [kind, arr] of Object.entries(props)) for (const p of arr) {
      const x = ox + p[0], z = oz + p[1], y = this.terrain.height(x, z);
      let t = kind, o = { x, z, y: y + KERB, a: p[2] || 0, s: p[3] ?? 1, c: null };
      if (kind === 'lamp') { o.s = p[3] / 9.5; col.circle(list, x, z, .16); }
      else if (kind === 'car') { t = 'car' + (p[3] % 7 < 3 ? 0 : p[3] % 7 < 5 ? 1 : 2); o.y = y; o.s = 1; o.c = CARCOL[p[3] % CARCOL.length]; o.col = []; col.box(o.col, x, z, o.a, 1.75, t === 'car1' ? 3.9 : 4.4); list.push(...o.col); }
      else if (kind === 'palm') col.circle(list, x, z, .26 * o.s); else if (kind === 'tree') col.circle(list, x, z, .22 * o.s);
      else if (kind === 'bush' && (x * 7 + z * 3 | 0) % 4 === 0) o.c = new THREE.Color(2.1, .55, 1.6);   // bougainvillea
      const it = this.types[t]; if (!it.items.has(id)) it.items.set(id, []); it.items.get(id).push(o);
    }
    this.dirty = true;
  }
  // tow parked cars away from where the player is about to appear
  clearCars(x, z, r, col) { for (const t of ['car0', 'car1', 'car2']) for (const [id, L] of this.types[t].items) this.types[t].items.set(id, L.filter(o => { const near = Math.hypot(o.x - x, o.z - z) < r; if (near) col.remove(o.col); return !near; })); this.dirty = true; }
  removeChunk(id) { for (const k in this.types) this.types[k].items.delete(id); this.dirty = true; }
  update(x, z) {
    if (!this.dirty && Math.hypot(x - this.last.x, z - this.last.y) < 18) return;
    this.dirty = false; this.last.set(x, z);
    const near = q().shadowRange * 1.5, k = q().props, m = new THREE.Matrix4(), qu = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(), p = new THREE.Vector3(), white = new THREE.Color(1, 1, 1), glow = [];
    for (const name in this.types) {
      const T = this.types[name], far = T.far * k, N = [], F = [];
      for (const list of T.items.values()) { const a = list[0]; if (!a) continue; if (Math.abs(a.x - x) > far + 420 || Math.abs(a.z - z) > far + 420) continue; for (const o of list) { const d = Math.hypot(o.x - x, o.z - z); if (d < near) N.push(o); else if (d < far) F.push(o); } }
      T.mesh = T.mesh.map((im) => {
        const L = im.userData.lod === 1 ? N : im.userData.lod === 0 ? F : N.concat(F);
        if (L.length > im.instanceMatrix.count) { const n = this.alloc(im.geometry, im.material, Math.ceil(L.length * 1.4)); n.castShadow = im.castShadow; n.userData = im.userData; this.scene.remove(im); im.dispose(); im = n; }
        L.forEach((o, i) => { p.set(o.x, o.y - .05, o.z); qu.setFromAxisAngle(up, o.a); s.setScalar(o.s); im.setMatrixAt(i, m.compose(p, qu, s)); im.setColorAt(i, o.c || white); });
        im.count = L.length; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; return im;
      });
      if (name === 'lamp') { const sl = [0, 0], nv = new THREE.Vector3(); let i = 0; for (const o of N.concat(F)) { if (i >= 1500) break; const px = o.x + Math.sin(o.a) * 2.4 * o.s, pz = o.z + Math.cos(o.a) * 2.4 * o.s; this.terrain.slope(px, pz, sl); nv.set(-sl[0], 1, -sl[1]).normalize(); qu.setFromUnitVectors(up, nv); this.pool.setMatrixAt(i++, m.compose(p.set(px, this.terrain.height(px, pz) + .2, pz), qu, s.setScalar(.35 + .65 * o.s))); } this.pool.count = i; this.pool.instanceMatrix.needsUpdate = true; }
      if (name === 'lamp') for (const o of N.concat(F)) glow.push(o.x + Math.sin(o.a) * 2.1 * o.s, o.y + 9.05 * o.s, o.z + Math.cos(o.a) * 2.1 * o.s);
    }
    this.glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glow, 3));
  }
  setNight(n) { this.lampHead.emissiveIntensity = n * 6; this.glow.opacity = n; this.glowPts.visible = n > .02; this.poolMat.opacity = n * n * .34; this.pool.visible = n > .1; }
}
