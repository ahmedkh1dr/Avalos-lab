// Every texture in the game is painted here at start-up, so there are no image files to manage.
import * as THREE from 'three';
import { rng } from '../core/util.js';

const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

// tileable value noise
function noise(S, cells, seed, oct = 4) {
  const out = new Float32Array(S * S); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const n = cells << o, r = rng(seed + o * 31), g = Float32Array.from({ length: n * n }, r);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S * n, v = y / S * n, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const i1 = (i + 1) % n, j1 = (j + 1) % n;
      out[y * S + x] += amp * ((g[j * n + i] * (1 - a) + g[j * n + i1] * a) * (1 - b) + (g[j1 * n + i] * (1 - a) + g[j1 * n + i1] * a) * b);
    }
    tot += amp; amp *= .5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
function paint(c, f) {
  const g = c.getContext('2d', { willReadFrequently: true }), S = c.width, im = g.getImageData(0, 0, S, c.height), d = im.data;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, p = f(x, y, y * S + x, d[i], d[i + 1], d[i + 2]); d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = 255; }
  g.putImageData(im, 0, 0); return c;
}
function toArray(canvases, srgb, aniso) {
  const S = canvases[0].width, data = new Uint8Array(S * S * 4 * canvases.length);
  canvases.forEach((c, i) => {
    const px = c.getContext('2d').getImageData(0, 0, S, S).data;
    for (let y = 0; y < S; y++) data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), (i * S + y) * S * 4);   // flip so v points up
  });
  const t = new THREE.DataArrayTexture(data, S, S, canvases.length);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
function normalFrom(h, S, k) {
  const c = canvas(S), at = (x, y) => h[((y + S) % S) * S + (x + S) % S];
  return paint(c, (x, y) => { const dx = (at(x - 1, y) - at(x + 1, y)) * k, dy = (at(x, y + 1) - at(x, y - 1)) * k, l = 1 / Math.hypot(dx, dy, 1); return [dx * l * 127 + 128, dy * l * 127 + 128, l * 127 + 128]; });
}

// ------------------------------------------------------------------ ground: one array layer per surface id
export function groundTextures(S, aniso) {
  const n1 = noise(S, 4, 1, 6), n2 = noise(S, 32, 2, 3), n3 = noise(S, 8, 3, 5), fine = new Float32Array(S * S), r = rng(5);
  for (let i = 0; i < fine.length; i++) fine[i] = r();
  const mk = (f) => paint(canvas(S), f), crack = (i) => Math.abs(n3[i] - .5);
  const asphalt = (b, warm, patch) => (x, y, i) => {
    let v = b + (n1[i] - .5) * 26 + (fine[i] - .5) * 30 + (n2[i] - .5) * 14;
    if (patch && crack(i) < .004) v -= 26;
    return [v + warm, v + warm * .55, v];
  };
  const pavers = (x, y, i) => {
    const s = S / 16, row = Math.floor(y / s * 2), u = (x + (row % 2) * s / 2) % s, w = (y * 2) % s, j = u < 1.2 || w < 2.4;
    const t = ((Math.floor((x + (row % 2) * s / 2) / s) % 16) * 7 + row * 13) % 5, v = 150 + t * 5 + (n2[i] - .5) * 30 + (fine[i] - .5) * 12 - (j ? 42 : 0);
    return [v + 10, v - 2, v - 20];
  };
  const layers = [
    asphalt(84, 4, true),                                                                                   // 0 main road
    asphalt(98, 9, true),                                                                                   // 1 residential street, sun-bleached
    pavers,                                                                                                 // 2 pavement
    (x, y, i) => { const v = .55 + n1[i] * .5 + (fine[i] - .5) * .45; return [92 * v, 108 * v, 54 * v]; },   // 3 grass
    (x, y, i) => { const s = S / 8, j = x % s < 1.5 || y % s < 1.5, v = 168 + (n1[i] - .5) * 40 + (fine[i] - .5) * 14 - (j ? 30 : 0); return [v, v - 9, v - 27]; }, // 4 paving
    (x, y, i) => { const v = (n1[i] - .5) * 40 + (fine[i] - .5) * 22 + (n2[i] - .5) * 18; return [198 + v, 172 + v, 134 + v * .9]; }, // 5 desert sand
    (x, y, i) => { const g = Math.max(0, n3[i] - .47) * 3.2, v = .8 + (fine[i] - .5) * .35 + (n2[i] - .5) * .3; return [(122 - 48 * g) * v, (96 + 8 * g) * v, (66 - 22 * g) * v]; }, // 6 farm soil
    (x, y, i) => [38 + n1[i] * 12, 82 + n1[i] * 20, 92 + n1[i] * 20],                                        // 7 water
    (x, y, i) => { const v = .8 + (fine[i] - .5) * .2 + n1[i] * .15; return [70 * v, 128 * v, 62 * v]; },    // 8 pitch
    (x, y, i) => { const st = (Math.floor(x / (S / 4)) % 2) * .1, v = .72 + st + n1[i] * .2 + (fine[i] - .5) * .22; return [92 * v, 124 * v, 54 * v]; }, // 9 fairway
    asphalt(74, 2, false),                                                                                  // 10 highway
  ];
  const map = layers.map(mk);
  const bump = [n => fine[n] * .7 + n2[n] * .5, null].map(f => f && Float32Array.from({ length: S * S }, (_, i) => f(i)))[0];
  const nrm = new THREE.CanvasTexture(normalFrom(bump, S, 1.1)); nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping; nrm.anisotropy = aniso;
  return { map: toArray(map, true, aniso), normal: nrm };
}

// ------------------------------------------------------------------ facades
// Each layer covers BAYS x FLOORS windows. Three canvases: colour, height (-> normal), mask (R rough, G glass, B night light).
export const FACADE = { BAYS: 4, FLOORS: 4, bay: 3.4, floor: 3.2 };
export const L = { STUCCO: 0, VILLA: 1, MODERN: 2, APT_A: 3, APT_B: 4, APT_C: 5, MALL: 6, OFFICE: 7, SHOP: 8, SCHOOL: 9, METAL: 10, STONE: 11, ROOF: 12, TILE: 13, PANEL: 14, BALCONY: 15, MASHRABIYA: 16 };

export function facadeTextures(S, aniso) {
  const N = 17, col = [], hgt = [], msk = [], B = S / 4;
  const n1 = noise(S, 3, 21, 6), n2 = noise(S, 24, 22, 3), r = rng(77);
  for (let i = 0; i < N; i++) { col.push(canvas(S)); hgt.push(canvas(S)); msk.push(canvas(S)); }
  const layer = (i, base, draw) => {
    const c = col[i].getContext('2d'), h = hgt[i].getContext('2d'), m = msk[i].getContext('2d');
    c.fillStyle = base; c.fillRect(0, 0, S, S); h.fillStyle = '#808080'; h.fillRect(0, 0, S, S); m.fillStyle = 'rgb(225,0,0)'; m.fillRect(0, 0, S, S);
    const o = {
      c, h, m,
      rect(x, y, w, hh, color, depth = 128, rough = 225, glass = 0, light = 0) {
        if (color) { c.fillStyle = color; c.fillRect(x, y, w, hh); }
        h.fillStyle = rgb(depth, depth, depth); h.fillRect(x, y, w, hh); m.fillStyle = rgb(rough, glass, light); m.fillRect(x, y, w, hh);
      },
      window(x, y, w, hh, { frame = '#e9e6df', mull = 1, trans = 0, sill = true, dark = 1, f = Math.max(1, B * .025) } = {}) {
        this.rect(x - f, y - f, w + 2 * f, hh + 2 * f, frame, 150, 170);
        const lit = r() < .42 ? 120 + r() * 135 : 0, g = c.createLinearGradient(x, y, x, y + hh), t = 30 + r() * 26;
        this.rect(x, y, w, hh, null, 60, 26, 255, lit);
        g.addColorStop(0, rgb(t * .55 * dark, t * .7 * dark, t * .85 * dark)); g.addColorStop(1, rgb(t * 1.15 * dark, t * 1.35 * dark, t * 1.5 * dark)); c.fillStyle = g; c.fillRect(x, y, w, hh);
        if (r() < .55) { const cw = w * (.18 + r() * .25); c.fillStyle = rgb(205, 196, 178, .55); c.fillRect(x, y, cw, hh); if (r() < .6) c.fillRect(x + w - cw * .8, y, cw * .8, hh); }  // curtains
        for (let k = 1; k <= mull; k++) this.rect(x + w * k / (mull + 1) - f / 2, y, f, hh, frame, 120, 150);
        for (let k = 1; k <= trans; k++) this.rect(x, y + hh * k / (trans + 1) - f / 2, w, f, frame, 120, 150);
        if (sill) { this.rect(x - f * 2, y + hh + f, w + 4 * f, f * 1.6, '#d8d0c0', 190); c.fillStyle = 'rgba(40,30,20,.22)'; c.fillRect(x - f * 2, y + hh + f * 2.6, w + 4 * f, f * 1.4); }
        c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x, y, w, f * 1.6); c.fillRect(x, y, f, hh);
      },
      each(f) { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) f(i * B, j * B, i, j); },
    };
    draw && draw(o);
    paint(col[i], (x, y, k, R, G, BB) => { const s = 1 + (n1[k] - .5) * .16 + (n2[k] - .5) * .05; return [R * s, G * s, BB * s]; });
  };
  const ac = (o, x, y) => { o.rect(x, y, B * .2, B * .13, '#dcdcd6', 215, 150); o.c.fillStyle = '#8b8f90'; o.c.beginPath(); o.c.arc(x + B * .075, y + B * .065, B * .048, 0, 7); o.c.fill(); };

  layer(L.STUCCO, '#ffffff');
  layer(L.VILLA, '#ffffff', o => o.each((x, y, i, j) => {
    const w = B * .34, h = B * .52, wx = x + B * .33, wy = y + B * .24;
    o.window(wx, wy, w, h, { mull: 1, trans: 1, frame: '#6b4a32' });
    for (const s of [-1, 1]) { const sx = s < 0 ? wx - w * .56 : wx + w * 1.04; o.rect(sx, wy, w * .5, h, '#7c5c43', 165, 200); o.c.fillStyle = 'rgba(0,0,0,.25)'; for (let k = 0; k < 9; k++) o.c.fillRect(sx, wy + h * k / 9, w * .5, 1.4); }
    o.rect(x + B * .2, wy - B * .1, B * .6, B * .045, '#efe6d2', 200);
    if (j === 3) o.rect(x, y + B * .97, B, B * .03, '#e2d6bf', 190);
  }));
  layer(L.MODERN, '#ffffff', o => o.each((x, y, i) => {
    if (i % 2 === 0) o.window(x + B * .1, y + B * .14, B * .82, B * .74, { frame: '#2d2d2f', mull: 2, sill: false });
    else { o.rect(x, y, B, B, '#a48b6d', 118, 190); o.c.fillStyle = 'rgba(40,25,10,.25)'; for (let k = 0; k < 14; k++) o.c.fillRect(x, y + B * k / 14, B, 1.6); o.window(x + B * .36, y + B * .16, B * .26, B * .7, { frame: '#2d2d2f', mull: 0, sill: false }); }
  }));
  for (const [id, wd, ht, fr] of [[L.APT_A, .42, .44, '#f2efe8'], [L.APT_B, .5, .5, '#5a4a3c'], [L.APT_C, .36, .5, '#8a8f92']])
    layer(id, '#ffffff', o => o.each((x, y, i, j) => {
      o.window(x + B * (1 - wd) / 2, y + B * .24, B * wd, B * ht, { frame: fr, mull: 1 });
      if (id === L.APT_A) o.rect(x, y + B * .965, B, B * .035, '#e8dcc4', 175);
      if (id === L.APT_B) o.rect(x, y, B * .07, B, '#d9c7a6', 185);
      if (r() < .4) ac(o, x + B * .06, y + B * .78);
      if (r() < .5) { o.c.fillStyle = 'rgba(80,60,40,.09)'; o.c.fillRect(x + B * r(), y, B * .05, B); }
    }));
  layer(L.MALL, '#dfdcd4', o => o.each((x, y, i, j) => {
    if (i < 3) { o.window(x, y + B * .06, B, B * .8, { frame: '#3b4044', mull: 1, trans: 1, sill: false, dark: 1.1 }); }
    else { o.rect(x, y, B, B, '#d5cbb8', 150, 190); o.c.strokeStyle = 'rgba(0,0,0,.18)'; o.c.strokeRect(x + 1, y + 1, B / 2, B / 2); o.c.strokeRect(x + B / 2, y + B / 2, B / 2 - 1, B / 2 - 1); }
    o.rect(x, y + B * .86, B, B * .14, '#c9c1b2', 170, 170);
  }));
  layer(L.OFFICE, '#2b343b', o => o.each((x, y) => { for (let k = 0; k < 2; k++) o.window(x + B * k / 2 + 2, y + 2, B / 2 - 4, B * .74, { frame: '#59636a', mull: 0, sill: false, dark: 1.25, f: 2 }); o.rect(x, y + B * .78, B, B * .2, '#3d4a53', 118, 70, 90); }));
  const shopCol = ['#7a2d24', '#23435c', '#2f5140', '#5c4526', '#3b3b40', '#6a5b1e'];
  layer(L.SHOP, '#cfc4b0', o => o.each((x, y, i, j) => {
    o.window(x + B * .06, y + B * .3, B * .88, B * .66, { frame: '#777d80', mull: 2, sill: false, dark: 1.7 });
    o.rect(x + B * .02, y + B * .05, B * .96, B * .22, shopCol[(i * 5 + j * 3) % 6], 205, 150, 0, 60);
  }));
  layer(L.SCHOOL, '#ffffff', o => o.each((x, y, i) => { o.window(x + B * .1, y + B * .26, B * .8, B * .42, { frame: '#54718a', mull: 3 }); o.rect(x, y + B * .92, B, B * .08, '#b98d5b', 160); if (i % 2) o.rect(x, y, B * .06, B, '#d9d0bd', 190); }));
  layer(L.METAL, '#c3c8c9', o => { for (let k = 0; k < 64; k++) { const x = k * S / 64; o.rect(x, 0, S / 128, S, '#aeb4b6', 90, 130); } });
  layer(L.STONE, '#e9dcc2', o => { const s = S / 16; for (let j = 0; j < 32; j++) for (let i = 0; i < 17; i++) { const v = 225 + r() * 26; o.rect(i * s - (j % 2) * s / 2 + 1, j * s / 2 + 1, s - 2, s / 2 - 2, rgb(v, v * .935, v * .82), 160); } });
  layer(L.ROOF, '#b9ae9b', o => { const s = S / 16; for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const v = 168 + r() * 20; o.rect(i * s + 1, j * s + 1, s - 2, s - 2, rgb(v + 8, v, v - 16), 135); } });
  layer(L.TILE, '#a4553a', o => { const s = S / 24; for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) { const v = .8 + r() * .35, g = o.c.createLinearGradient(i * s, 0, i * s + s, 0); g.addColorStop(0, rgb(112 * v, 54 * v, 36 * v)); g.addColorStop(.5, rgb(190 * v, 100 * v, 68 * v)); g.addColorStop(1, rgb(112 * v, 54 * v, 36 * v)); o.c.fillStyle = g; o.c.fillRect(i * s, j * s, s, s); o.c.fillStyle = 'rgba(40,10,0,.4)'; o.c.fillRect(i * s, j * s + s - 2, s, 2); o.h.fillStyle = '#a0a0a0'; o.h.fillRect(i * s + s * .25, j * s, s * .5, s); } });
  layer(L.PANEL, '#f1f1ee', o => { const s = S / 4; for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) { o.rect(i * s, j * s / 2, s, 2, '#b9bcbd', 70); o.rect(i * s, j * s / 2, 2, s / 2, '#b9bcbd', 70); } });
  layer(L.BALCONY, '#ffffff', o => o.each((x, y) => {
    o.rect(x + B * .05, y + B * .08, B * .9, B * .86, '#4a4038', 30, 220); o.window(x + B * .24, y + B * .22, B * .5, B * .7, { frame: '#efece4', mull: 1, sill: false, dark: .8 });
    const g = o.c.createLinearGradient(0, y, 0, y + B * .4); g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); o.c.fillStyle = g; o.c.fillRect(x + B * .05, y + B * .08, B * .9, B * .4);
    o.rect(x, y + B * .62, B, B * .34, '#ffffff', 200); for (let k = 0; k < 7; k++) o.rect(x + B * (.07 + k * .127), y + B * .67, B * .05, B * .2, '#8d8071', 110);
  }));
  layer(L.MASHRABIYA, '#e6d9bf', o => o.each((x, y) => { // pointed-arch mosque windows
    const cx = x + B / 2, p = (g, k) => { g.beginPath(); g.moveTo(cx - B * k, y + B * .92); g.lineTo(cx - B * k, y + B * .42); g.quadraticCurveTo(cx - B * k, y + B * .22, cx, y + B * .1); g.quadraticCurveTo(cx + B * k, y + B * .22, cx + B * k, y + B * .42); g.lineTo(cx + B * k, y + B * .92); g.fill(); };
    o.c.fillStyle = '#cdb78e'; p(o.c, .27); o.h.fillStyle = '#b0b0b0'; p(o.h, .27); o.c.fillStyle = '#34424a'; p(o.c, .2); o.h.fillStyle = '#404040'; p(o.h, .2); o.m.fillStyle = 'rgb(60,200,210)'; p(o.m, .2);
    o.c.strokeStyle = '#c9b48a'; o.c.lineWidth = 2; for (let k = -3; k <= 3; k++) { o.c.beginPath(); o.c.moveTo(cx + k * B * .06, y + B * .2); o.c.lineTo(cx + k * B * .06, y + B * .92); o.c.stroke(); }
  }));
  const nrm = hgt.map(c => { const d = c.getContext('2d').getImageData(0, 0, S, S).data, h = new Float32Array(S * S); for (let i = 0; i < h.length; i++) h[i] = d[i * 4] / 255; return normalFrom(h, S, 2.2); });
  return { map: toArray(col, true, aniso), normal: toArray(nrm, false, aniso), mask: toArray(msk, false, aniso) };
}

// ------------------------------------------------------------------ foliage and small things
export function frondTexture() { // feathery date-palm leaf
  const c = canvas(512, 256), g = c.getContext('2d'), r = rng(3); g.lineCap = 'round';
  for (let k = 0; k < 150; k++) { const t = k / 150, x = 20 + t * 470, s = k % 2 ? 1 : -1, len = 112 * Math.sin(Math.PI * Math.min(1, t * .84 + .16)) + 10, v = .7 + r() * .55, y = 128 + s * len * (.86 + r() * .14), dx = 26 + r() * 22; g.strokeStyle = rgb(104 * v, 118 * v, 72 * v); g.lineWidth = 4.2; g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + dx * .4, 128 + s * len * .5, x + dx, y); g.stroke(); }
  g.strokeStyle = '#a39c64'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, 128); g.lineTo(500, 128); g.stroke(); return tex(c);
}
export function leafTexture() { // clump of small leaves with a broken edge
  const c = canvas(512), g = c.getContext('2d'), r = rng(9), B = Array.from({ length: 9 }, () => [256 + (r() - .5) * 270, 256 + (r() - .5) * 270, 70 + r() * 60]);
  for (let k = 0; k < 2600; k++) { const b = B[(r() * 9) | 0], a = r() * 6.283, d = Math.sqrt(r()) * b[2], x = b[0] + Math.cos(a) * d, y = b[1] + Math.sin(a) * d, v = .45 + .35 * k / 2600 + r() * .45, s = 6 + r() * 7; if (x < 12 || y < 12 || x > 500 || y > 500) continue; g.fillStyle = rgb(92 * v, 106 * v, 58 * v); g.save(); g.translate(x, y); g.rotate(r() * 6.28); g.beginPath(); g.ellipse(0, 0, s, s * .42, 0, 0, 7); g.fill(); g.restore(); }
  return tex(c);
}
export function barkTexture() { const n = noise(128, 4, 60, 4); const t = tex(paint(canvas(128), (x, y, i) => { const b = (y % 16) < 3 ? -26 : 0, v = 118 + (n[i] - .5) * 90 + b; return [v, v * .84, v * .64]; })); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
export function kerbTexture() { const c = canvas(64, 4), g = c.getContext('2d'); g.fillStyle = '#ddd8ca'; g.fillRect(0, 0, 32, 4); g.fillStyle = '#2b2b2b'; g.fillRect(32, 0, 32, 4); const t = tex(c); t.wrapS = THREE.RepeatWrapping; return t; }
export function glowTexture() { const c = canvas(64), g = c.getContext('2d'), k = g.createRadialGradient(32, 32, 0, 32, 32, 32); k.addColorStop(0, 'rgba(255,255,255,1)'); k.addColorStop(.25, 'rgba(255,240,210,.45)'); k.addColorStop(1, 'rgba(255,220,160,0)'); g.fillStyle = k; g.fillRect(0, 0, 64, 64); return tex(c); }
export function poolTexture() { const S = 128; return tex(paint(canvas(S), (x, y) => { const r = Math.min(1, Math.hypot(x - 63.5, y - 63.5) / 63), v = 255 * (1 - r * r) ** 2; return [v, v, v]; })); }
export function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
