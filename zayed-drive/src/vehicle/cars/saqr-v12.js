// SAQR V12 - an original mid-engine hypercar designed for this game (not a real or licensed model).
// Axes: +z forward, +y up, +x driver's left. Origin on the road between the axles. Metres.
import * as THREE from 'three';

export const spec = {
  name: 'Saqr V12', tagline: '6.5 L V12 · 770 hp · AWD',
  paints: { 'Nile Teal': 0x04606a, 'Desert Copper': 0xa8481a, 'Moon White': 0xe4e4df, 'Midnight': 0x0a0d18, 'Hibiscus': 0x9c0b1c, 'Solar': 0xe0a008 },
  mass: 1575, inertia: 2050, wheelbase: 2.7, cgToFront: 1.55, track: 1.7, cgHeight: .42, halfWidth: 1.02, halfLength: 2.42,
  wheelRadius: .355, awdFront: .38, grip: 1.32, drag: .62, downforce: 1.15, maxSteer: .58, brakeForce: 21500, brakeBias: .6,
  gears: [3.09, 2.19, 1.63, 1.29, 1.03, .84, .69], reverse: 2.9, final: 4.15, idle: 950, redline: 8600, limiter: 8750, shiftTime: .09,
  torque: [[800, 380], [2000, 520], [3500, 610], [5000, 680], [6750, 720], [8000, 672], [8750, 590]],
  eye: [.345, .945, -.1], hood: [0, .98, .75],
  wheels: [[.86, 1.42], [-.86, 1.42], [.87, -1.28], [-.87, -1.28]],   // x, z : FL FR RL RR
};

// smooth curve through [z, value] keys
function curve(keys) {
  const k = [...keys].sort((a, b) => a[0] - b[0]), n = k.length, m = k.map((_, i) => { const a = k[Math.max(0, i - 1)], b = k[Math.min(n - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  return (z) => { if (z <= k[0][0]) return k[0][1]; if (z >= k[n - 1][0]) return k[n - 1][1]; let i = 0; while (z > k[i + 1][0]) i++; const h = k[i + 1][0] - k[i][0], t = (z - k[i][0]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * k[i + 1][1] + (t3 - t2) * h * m[i + 1]; };
}
const ZF = 1.42, ZR = -1.28, RW = .355;
// ---- body lines: edit these to reshape the car
const LINES = {
  wideW: curve([[-2.36, .84], [-2.1, .96], [-1.28, 1.02], [-.55, .965], [.25, .92], [.95, .955], [1.42, .99], [1.85, .95], [2.15, .83], [2.42, .56]]),
  wideY: curve([[-2.36, .66], [-1.28, .68], [-.2, .56], [.8, .54], [1.42, .58], [2.0, .44], [2.42, .34]]),
  crestW: curve([[-2.36, .78], [-2.1, .86], [-1.28, .87], [-.55, .84], [.25, .8], [.95, .82], [1.42, .84], [1.85, .79], [2.15, .68], [2.42, .47]]),
  crestY: curve([[-2.36, .9], [-1.9, .955], [-1.28, .965], [-.6, .87], [.2, .755], [.95, .79], [1.42, .815], [1.85, .69], [2.15, .555], [2.42, .425]]),
  deckW: curve([[-2.36, .56], [-1.28, .55], [0, .6], [1, .55], [1.6, .46], [2.42, .27]]),
  deckY: curve([[-2.36, .885], [-1.28, .9], [-.5, .84], [.3, .745], [1, .72], [1.42, .675], [1.9, .565], [2.42, .405]]),
  midY: curve([[-2.36, .895], [-1.28, .92], [0, .8], [1, .745], [1.42, .705], [1.9, .59], [2.42, .425]]),
  sillY: curve([[-2.36, .4], [-2, .27], [-1.6, .19], [0, .15], [1.9, .15], [2.42, .17]]),
  roofY: curve([[1.3, .7], [.95, .865], [.55, 1.025], [.15, 1.118], [-.25, 1.135], [-.7, 1.1], [-1.3, 1.01], [-1.95, .9]]),
  roofW: curve([[1.3, .56], [.9, .64], [.4, .64], [-.2, .6], [-.8, .52], [-1.4, .38], [-1.95, .22]]),
  baseW: curve([[1.3, .63], [.9, .75], [.4, .8], [-.2, .8], [-.8, .74], [-1.4, .56], [-1.95, .34]]),
};
const arch = (z) => { for (const [c, r] of [[ZF, .415], [ZR, .425]]) { const d = Math.abs(z - c); if (d < r) return RW + Math.sqrt(r * r - d * d); } return 0; };

export function build(paintHex = spec.paints['Nile Teal']) {
  const paint = new THREE.MeshPhysicalMaterial({ color: paintHex, metalness: .55, roughness: .34, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.25 });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: .42, metalness: .35 }), black = new THREE.MeshStandardMaterial({ color: 0x060607, roughness: .85 }), trim = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: .3, metalness: .6 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a1014, roughness: .03, metalness: 0, transparent: true, opacity: .55, envMapIntensity: 1.6, depthWrite: false }), dark = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: .9, side: THREE.BackSide });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f1ff, emissiveIntensity: 1.6, roughness: .2 }), tail = new THREE.MeshStandardMaterial({ color: 0x5a0508, emissive: 0xff1420, emissiveIntensity: .7, roughness: .25 }), rev = new THREE.MeshStandardMaterial({ color: 0x999999, emissive: 0xffffff, emissiveIntensity: 0 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a9da2, roughness: .35, metalness: .9 }), copper = new THREE.MeshStandardMaterial({ color: 0xb8662c, roughness: .35, metalness: .85 });
  const car = new THREE.Group(), body = new THREE.Group(), cabin = new THREE.Group(); car.add(body); body.add(cabin);
  const mesh = (g, m, parent = body, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; parent.add(o); return o; };
  const box = (w, h, d, x, y, z, m, rx = 0, ry = 0, rz = 0, parent = body) => { const o = mesh(new THREE.BoxGeometry(w, h, d), m, parent); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };

  // ---- lofted panels. Each panel is a grid (station x step); regions can be reassigned to other materials and recessed.
  const buckets = new Map();
  const panel = (zs, steps, at, mat) => {
    const nz = zs.length, V = [], nor = [];
    for (let i = 0; i < nz; i++) for (let j = 0; j <= steps; j++) V.push(at(zs[i], j / steps));
    const id = (i, j) => i * (steps + 1) + j, a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < nz; i++) for (let j = 0; j <= steps; j++) { const p = V[id(Math.max(0, i - 1), j)], q = V[id(Math.min(nz - 1, i + 1), j)], r = V[id(i, Math.max(0, j - 1))], s = V[id(i, Math.min(steps, j + 1))]; a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]); b.set(s[0] - r[0], s[1] - r[1], s[2] - r[2]); nor.push(b.cross(a).normalize().clone()); }
    for (let i = 0; i < nz - 1; i++) for (let j = 0; j < steps; j++) {
      const R = mat((zs[i] + zs[i + 1]) / 2, (j + .5) / steps, V[id(i, j)][0]); if (!R) continue; const [m, depth = 0] = Array.isArray(R) ? R : [R];
      if (!buckets.has(m)) buckets.set(m, { p: [], n: [] }); const B = buckets.get(m), c = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
      for (const mir of [1, -1]) for (const k of mir > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { const v = V[c[k]], n = nor[c[k]]; B.p.push((v[0] - n.x * depth) * mir, v[1] - n.y * depth, v[2] - n.z * depth); B.n.push(n.x * mir, n.y, n.z); }
    }
  };
  const flush = (parent, matOf = (m) => m) => { for (const [m, B] of buckets) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3)); const o = mesh(g, matOf(m), parent); if (m === glass) { o.castShadow = false; o.renderOrder = 2; } if (m === dark) o.castShadow = false; } buckets.clear(); };
  const range = (a, b, n, extra = []) => [...new Set([...Array.from({ length: n + 1 }, (_, i) => +(a + (b - a) * i / n).toFixed(4)), ...extra])].filter(z => z >= Math.min(a, b) && z <= Math.max(a, b)).sort((p, q) => p - q);
  const archZ = [ZF, ZR].flatMap((c, i) => { const r = i ? .425 : .415; return Array.from({ length: 25 }, (_, k) => +(c - r * Math.cos(k / 24 * Math.PI)).toFixed(4)); });
  const Z = range(-2.36, 2.42, 96, [...archZ, ...archZ.filter((_, i) => i % 25 === 0 || i % 25 === 24).flatMap(z => [z - .0015, z + .0015])]);
  const lx = (a, b, t) => a + (b - a) * t, K = LINES, bulge = (t) => Math.sin(t * Math.PI);
  const low = (z) => Math.max(K.sillY(z), arch(z)), wy = (z) => Math.max(K.wideY(z), arch(z) + .015), inn = (z) => (arch(z) ? .012 : .055);
  const P0 = (z) => [K.wideW(z) - inn(z), low(z)], P1 = (z) => [K.wideW(z), wy(z)], P2 = (z) => [K.crestW(z), Math.max(K.crestY(z), wy(z) + .03)], P3 = (z) => [K.deckW(z), K.deckY(z)], P4 = (z) => [0, K.midY(z)];
  const span = (A, B, bx, by) => (z, t) => { const a = A(z), b = B(z), k = bulge(t); return [lx(a[0], b[0], t) + bx * k, lx(a[1], b[1], t) + by * k, z]; };
  const inR = (z, a, b) => z > a && z < b;
  // the bodywork is open where the cabin sits; a dark inner skin shows through vents and gaps
  const open = (z, x) => z > -.74 && z < 1.12 && x < K.baseW(z) - .015, skin = (z, t, x) => (open(z, x) || nearArch(z) ? null : [black, .1]), nearArch = (z) => Math.abs(z - ZF) < .47 || Math.abs(z - ZR) < .48;
  const A = span(P0, P1, .012, 0), B = span(P1, P2, .022, .006), C = span(P2, P3, 0, .012), D = span(P3, P4, 0, .01);
  panel(Z, 10, A, (z, t) => (t < .1 && !arch(z) ? carbon : z < -2.0 && t < .5 ? carbon : paint)); panel(Z, 10, B, () => paint);
  panel(Z, 12, C, (z, t, x) => (open(z, x) ? null : paint)); panel(Z, 9, D, (z, t, x) => (open(z, x) ? null : z < -1.55 && t > .15 ? (Math.floor(z * 22) % 2 ? [black, .02] : carbon) : paint));
  for (const S of [A, B, C, D]) panel(Z, 5, S, skin);
  // crisp inserts laid on the surface: four [z, t] corners on a panel
  const insert = (S, q, m, lift = .004) => { const n = 14, r = 6, V = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= r; j++) { const u = i / n, v = j / r, z = lx(lx(q[0][0], q[1][0], u), lx(q[3][0], q[2][0], u), v), t = lx(lx(q[0][1], q[1][1], u), lx(q[3][1], q[2][1], u), v), p = S(z, t), e = .01, a = S(z + e, t), b = S(z, Math.min(1, t + e)), nx = (b[1] - p[1]) * (a[2] - p[2]) - (b[2] - p[2]) * (a[1] - p[1]), ny = (b[2] - p[2]) * (a[0] - p[0]) - (b[0] - p[0]) * (a[2] - p[2]), nz = (b[0] - p[0]) * (a[1] - p[1]) - (b[1] - p[1]) * (a[0] - p[0]), l = Math.hypot(nx, ny, nz) || 1; V.push([p[0] + nx / l * lift, p[1] + ny / l * lift, p[2] + nz / l * lift, nx / l, ny / l, nz / l]); }
    if (!buckets.has(m)) buckets.set(m, { p: [], n: [] }); const K2 = buckets.get(m), id = (i, j) => i * (r + 1) + j; for (let i = 0; i < n; i++) for (let j = 0; j < r; j++) { const c = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]; const p = V[c[0]], a = V[c[1]], b = V[c[2]], fl = ((a[1] - p[1]) * (b[2] - p[2]) - (a[2] - p[2]) * (b[1] - p[1])) * p[3] + ((a[2] - p[2]) * (b[0] - p[0]) - (a[0] - p[0]) * (b[2] - p[2])) * p[4] + ((a[0] - p[0]) * (b[1] - p[1]) - (a[1] - p[1]) * (b[0] - p[0])) * p[5] > 0; for (const mir of [1, -1]) for (const k of (mir > 0) === fl ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { const v = V[c[k]]; K2.p.push(v[0] * mir, v[1], v[2]); K2.n.push(v[3] * mir, v[4], v[5]); } } };
  insert(A, [[-.86, .3], [.18, .62], [.02, .98], [-.86, .98]], black); insert(B, [[-.86, .02], [-.02, .02], [-.2, .3], [-.86, .44]], black); insert(A, [[-.85, .56], [.06, .76], [.05, .8], [-.85, .64]], carbon, .012);   // side scoop with a blade
  insert(A, [[1.93, .2], [2.38, .16], [2.38, .72], [1.98, .86]], black); insert(A, [[1.96, .5], [2.38, .42], [2.38, .47], [1.96, .56]], carbon, .012);                                                                    // corner ducts
  insert(B, [[1.72, .6], [2.37, .5], [2.37, .66], [1.78, .74]], lamp, .006); insert(B, [[1.66, .5], [2.39, .4], [2.39, .76], [1.72, .84]], black, .003);                                                                  // light blade
  insert(B, [[-2.355, .5], [-2.02, .56], [-2.05, .66], [-2.355, .72]], tail, .006); insert(B, [[-2.355, .42], [-1.97, .52], [-2.0, .7], [-2.355, .8]], black, .003);
  insert(D, [[1.42, .1], [1.86, .16], [1.8, .62], [1.36, .72]], black); insert(D, [[1.5, .12], [1.53, .12], [1.48, .69], [1.45, .7]], carbon, .012); insert(D, [[1.65, .13], [1.68, .14], [1.62, .66], [1.59, .67]], carbon, .012);   // bonnet vents
  for (let k = 0; k < 4; k++) insert(C, [[1.02 + k * .08, .3], [1.06 + k * .08, .3], [1.04 + k * .08, .78], [1.0 + k * .08, .78]], black);
  // cabin
  const zc = range(-1.95, 1.3, 76), C0 = (z) => [K.baseW(z), K.deckY(z) - .025], C1 = (z) => [K.roofW(z), K.roofY(z) - .045], C2 = (z) => [0, K.roofY(z)];
  const sideMat = (z, t) => (z > -.62 && z < 1.16 && t > .08 && t < .965 ? glass : z > 1.16 ? trim : paint), topMat = (z, t) => (z > .16 ? (t > .03 ? glass : trim) : z > -.66 ? carbon : z > -.72 ? trim : t < .16 ? paint : Math.floor(z * 11) % 2 ? [black, .03] : carbon);
  panel(zc, 10, span(C0, C1, .03, .0), sideMat); panel(zc, 12, span(C1, C2, 0, .018), topMat);
  flush(body);
  // inside faces of the roof and pillars, only solid parts
  panel(zc.filter(z => z > -.75), 10, span(C0, C1, .03, 0), (z, t) => (sideMat(z, t) === glass ? null : dark)); panel(zc.filter(z => z > -.75), 12, span(C1, C2, 0, .018), (z, t) => (z > .16 && t > .03 ? null : dark)); flush(cabin);

  // ---- nose, tail and underbody
  const cap = (z, pts, m) => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])).concat(pts.slice().reverse().map(p => new THREE.Vector2(-p[0], p[1])))); const g = new THREE.ShapeGeometry(s); if (z < 0) g.rotateY(Math.PI); g.translate(0, 0, z); return mesh(g, m); };
  cap(2.415, [P0(2.42), P1(2.42), P2(2.42), P3(2.42), P4(2.42)], paint); cap(2.424, [[.5, .19], [.5, .3], [.32, .325], [0, .33]], black);
  for (let k = 0; k < 3; k++) box(.94 - k * .06, .008, .012, 0, .215 + k * .035, 2.43, trim);
  cap(-2.355, [P0(-2.36), P1(-2.36), P2(-2.36), P3(-2.36), P4(-2.36)], black);
  box(1.5, .02, .03, 0, .785, -2.372, tail); for (const s of [1, -1]) { box(.2, .02, .03, s * .72, .74, -2.37, tail, 0, 0, s * .45); box(.1, .035, .02, s * .5, .5, -2.37, rev); }
  for (const [w, l, z] of [[1.7, 1.75, .07], [1.16, .9, 1.42], [1.16, .9, -1.28], [1.5, .3, 2.05], [1.6, .5, -2]]) box(w, .1, l, 0, .2, z, black);
  // wheel wells
  const well = new THREE.MeshStandardMaterial({ color: 0x050505, side: THREE.DoubleSide, roughness: 1 });
  for (const [z, r] of [[ZF, .41], [ZR, .42]]) for (const s of [1, -1]) { const w = mesh(new THREE.CylinderGeometry(r, r, .22, 24, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), well); w.position.set(s * .85, RW, z); const d = mesh(new THREE.CircleGeometry(r - .015, 28).rotateY(Math.PI / 2), well, body, false); d.position.set(s * .735, RW, z); w.castShadow = false; }
  // splitter, sills, diffuser
  const blade = (pts, y, h, m) => { const s = new THREE.Shape(pts.concat(pts.slice().reverse().map(p => [-p[0], p[1]])).map(p => new THREE.Vector2(p[0], -p[1]))); const o = mesh(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2), m); o.position.y = y; return o; };
  blade([[.92, 1.88], [.87, 2.18], [.6, 2.47], [0, 2.52]], .115, .022, carbon); for (const s of [1, -1]) { box(.05, .07, 1.66, s * .93, .13, .08, carbon); box(.02, .13, .3, s * .9, .19, 2.02, carbon, 0, s * -.35); box(.03, .1, .34, s * .965, .2, -.62, carbon, .12); }
  box(1.5, .02, .55, 0, .27, -2.12, carbon, .3); for (let k = -3; k <= 3; k++) box(.014, .13, .42, k * .21, .27, -2.17, carbon, .22);
  for (const s of [1, -1]) box(.34, .012, .02, s * .5, .62, -2.366, trim, 0, 0, s * .1);
  for (const s of [1, -1]) { const o = mesh(new THREE.CylinderGeometry(.062, .056, .16, 20, 1, true).rotateX(Math.PI / 2), copper); o.material.side = THREE.DoubleSide; o.position.set(s * .1, .62, -2.38); const i = mesh(new THREE.CircleGeometry(.054, 18).rotateY(Math.PI), black); i.position.set(s * .1, .62, -2.36); }
  // rear wing: aerofoil on two swan-neck posts
  const foil = new THREE.Shape(); foil.moveTo(-.2, .035); foil.quadraticCurveTo(-.02, -.045, .17, -.012); foil.quadraticCurveTo(.2, .004, .17, .014); foil.quadraticCurveTo(0, .008, -.2, .052);
  const wing = mesh(new THREE.ExtrudeGeometry(foil, { depth: 1.74, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -.87).rotateY(-Math.PI / 2), carbon); wing.position.set(0, 1.2, -2.1);
  for (const s of [1, -1]) { box(.02, .3, .055, s * .46, 1.045, -2.02, carbon, -.2); box(.014, .1, .4, s * .875, 1.2, -2.1, carbon, .04); }
  // mirrors
  const mirror = new THREE.MeshStandardMaterial({ color: 0xc8d4dc, metalness: 1, roughness: .04 });
  for (const s of [1, -1]) { box(.2, .02, .05, s * .86, .845, .72, carbon, 0, 0, s * .22); const m = mesh(new THREE.SphereGeometry(.1, 16, 12), paint); m.scale.set(1.15, .62, .8); m.position.set(s * 1, .9, .71); const g = mesh(new THREE.CircleGeometry(.075, 16).rotateY(Math.PI), mirror); g.scale.set(1.15, .62, 1); g.position.set(s * 1, .9, .622); }
  // shut lines
  const line = (pts, w = .007) => { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))); mesh(new THREE.TubeGeometry(c, 24, w, 4), black, body, false); };
  const onSide = (z, t) => { const q = t < 1 ? span(P0, P1, .012, 0)(z, t) : span(P1, P2, .022, .006)(z, t - 1); return [q[0] + .001, q[1], q[2]]; };
  for (const s of [1, -1]) { line([[.9, 1.95], [.93, 1.5], [.96, 1.0], [.95, .5], [.9, .14]].map(([z, t]) => { const p = onSide(z, t); return [p[0] * s, p[1], p[2]]; })); line([[-.1, 1.98], [-.16, 1.5], [-.05, 1.1]].map(([z, t]) => { const p = onSide(z, t); return [p[0] * s, p[1], p[2]]; })); }
  // own badge: three falcon feathers
  for (const [x, l, r] of [[0, .1, 0], [.024, .075, -.35], [-.024, .075, .35]]) box(.012, .006, l, x, K.midY(2.2) + .012, 2.2, steel, .3, r);

  // ---- interior
  const leather = new THREE.MeshStandardMaterial({ color: 0x1b1b1e, roughness: .75 }), accent = new THREE.MeshStandardMaterial({ color: 0x9a5226, roughness: .7 }), I = (w, h, d, x, y, z, m, rx = 0, ry = 0, rz = 0) => box(w, h, d, x, y, z, m, rx, ry, rz, cabin);
  I(1.44, .04, 1.9, 0, .25, .1, leather); I(.26, .3, 1.3, 0, .42, .1, leather); I(1.42, .55, .06, 0, .62, -.68, leather, -.2);
  const dash = mesh(new THREE.CylinderGeometry(.17, .22, 1.4, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), leather, cabin); dash.scale.set(1, .62, 1.5); dash.rotation.x = -Math.PI / 2 * 0; dash.position.set(0, .68, .74);
  I(1.4, .14, .5, 0, .665, .84, leather, .12); I(1.36, .012, .02, 0, .7, .56, accent); I(.24, .15, .02, 0, .67, .53, black, -.35); for (const x of [-.52, .62]) { const v = mesh(new THREE.TorusGeometry(.035, .008, 8, 18), steel, cabin); v.position.set(x, .7, .55); }
  for (const s of [1, -1]) { I(.42, .1, .48, s * .37, .36, -.12, leather, -.12); I(.42, .62, .1, s * .37, .62, -.45, leather, -.32); I(.24, .16, .08, s * .37, .95, -.565, leather, -.3); I(.07, .5, .14, s * .56, .58, -.4, accent, -.32); I(.07, .5, .14, s * .18, .58, -.4, accent, -.32); I(.05, .24, 1.3, s * .73, .6, .2, leather); I(.012, .02, .9, s * .7, .68, .2, accent); }
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 224; const gt = new THREE.CanvasTexture(cv); gt.colorSpace = THREE.SRGBColorSpace; const cl = mesh(new THREE.PlaneGeometry(.27, .118).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: gt, toneMapped: false }), cabin, false); cl.position.set(.37, .752, .418); cl.rotation.x = .3; I(.3, .14, .1, .37, .746, .474, black, .3);
  const wheel = new THREE.Group(); wheel.position.set(.37, .715, .31); wheel.rotation.x = .36; cabin.add(wheel); const spin = new THREE.Group(); wheel.add(spin);
  const rimS = new THREE.CatmullRomCurve3([[-.17, .05], [-.12, .125], [0, .14], [.12, .125], [.17, .05], [.165, -.06], [.1, -.125], [0, -.13], [-.1, -.125], [-.165, -.06]].map(p => new THREE.Vector3(p[0], p[1], 0)), true); mesh(new THREE.TubeGeometry(rimS, 60, .0165, 10, true), leather, spin);
  const hub = mesh(new THREE.CylinderGeometry(.036, .042, .035, 20).rotateX(Math.PI / 2), trim, spin); for (const s of [1, -1]) { box(.11, .032, .014, s * .1, .012, 0, trim, 0, 0, s * .12, spin); box(.03, .075, .006, s * .135, .05, .03, trim, 0, 0, s * -.2, spin); } box(.03, .09, .014, 0, -.08, 0, trim, 0, 0, 0, spin); box(.02, .014, .036, 0, .14, 0, accent, 0, 0, 0, spin);

  // ---- wheels
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: .92 }), rimM = new THREE.MeshStandardMaterial({ color: 0x2a2b2f, roughness: .3, metalness: .85 }), tread = [[.245, -.13], [.3, -.142], [.338, -.128], [.353, -.1], [.355, 0], [.353, .1], [.338, .128], [.3, .142], [.245, .13]].map(p => new THREE.Vector2(...p)), barrel = [[.245, -.13], [.25, -.12], [.225, -.09], [.215, .06], [.235, .105], [.25, .13]].map(p => new THREE.Vector2(...p));
  const wheels = spec.wheels.map(([x, z], i) => {
    const s = Math.sign(x), g = new THREE.Group(), st = new THREE.Group(), sp = new THREE.Group(); g.position.set(x, RW, z); g.add(st); st.add(sp); car.add(g); const W = i > 1 ? 1.16 : 1;
    const T = mesh(new THREE.LatheGeometry(tread, 48).rotateZ(-Math.PI / 2), rubber, sp); T.scale.x = W; const bm = rimM.clone(); bm.side = THREE.DoubleSide; const B = mesh(new THREE.LatheGeometry(barrel, 36).rotateZ(-Math.PI / 2 * s), bm, sp); B.scale.x = W;
    for (let k = 0; k < 7; k++) for (const o of [-.13, .13]) { const a = k / 7 * 6.28319 + o, sh = new THREE.Group(); sh.rotation.x = a; const b = mesh(new THREE.BoxGeometry(.03, .19, .026), rimM, sh); b.position.set(s * .1 * W, .148, 0); b.rotation.z = s * -.1; b.rotation.x = o * -1.1; sp.add(sh); }
    const c = mesh(new THREE.CylinderGeometry(.045, .055, .05, 6).rotateZ(Math.PI / 2), copper, sp); c.position.x = s * .1 * W; const lip = mesh(new THREE.TorusGeometry(.243, .007, 8, 48).rotateY(Math.PI / 2), copper, sp); lip.position.x = s * .128 * W;
    const d = mesh(new THREE.CylinderGeometry(.19, .19, .03, 36).rotateZ(Math.PI / 2), steel, sp); d.position.x = s * .01; const cal = mesh(new THREE.TorusGeometry(.165, .034, 8, 14, 1.15).rotateY(Math.PI / 2), copper, st); cal.scale.x = 1.5; cal.position.x = s * .012; cal.rotation.x = i < 2 ? 2.4 : -.4;
    return { group: g, steer: st, spin: sp, side: s };
  });
  // headlight beams (used at night)
  const beams = [1, -1].map(s => { const l = new THREE.SpotLight(0xf2f6ff, 0, 130, .42, .65, 1.35); l.position.set(s * .62, .62, 2.35); l.target.position.set(s * 1.1, -.8, 32); body.add(l, l.target); return l; });

  const ctx = cv.getContext('2d'); let lastG = 0;
  function gauges(t, { rpm, kmh, gear }) {
    if (t - lastG < .05) return; lastG = t; const W = 512, H = 224; ctx.fillStyle = '#05070a'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center';
    for (let i = 0; i < 44; i++) { const f = i / 44, on = rpm / 9000 > f; ctx.fillStyle = on ? (f > .92 ? '#ff3b30' : f > .8 ? '#ffb020' : '#e9f3f4') : '#1b2227'; const h = 10 + f * 22; ctx.fillRect(16 + i * 11, 40 - h, 8, h); }
    ctx.fillStyle = '#fff'; ctx.font = '700 104px system-ui,Arial'; ctx.fillText(String(Math.round(kmh)), 170, 134); ctx.font = '500 22px system-ui,Arial'; ctx.fillStyle = '#8fa4ab'; ctx.fillText('km/h', 170, 166); ctx.fillStyle = '#e59a5c'; ctx.font = '700 110px system-ui,Arial'; ctx.fillText(gear, 404, 138); ctx.fillStyle = '#8fa4ab'; ctx.font = '500 20px system-ui,Arial'; ctx.fillText(`${(rpm / 1000).toFixed(1)} ×1000`, 404, 170); gt.needsUpdate = true;
  }
  return {
    object: car, body, cabin, wheels, steering: spin, glass, gauges,
    setPaint: (h) => paint.color.set(h),
    setLights({ night, brake, reverse }) { tail.emissiveIntensity = brake ? 5 : night > .3 ? 1.5 : .7; rev.emissiveIntensity = reverse ? 3 : 0; lamp.emissiveIntensity = night > .3 ? 5 : 1.6; for (const l of beams) { l.intensity = night > .3 ? 260 : 0; l.visible = night > .3; } },
    firstPerson(on) { glass.opacity = on ? .13 : .55; },
  };
}
