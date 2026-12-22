// Minimap and full city map, both drawn from data/world.json.
const COL = { motorway: '#f0a35e', trunk: '#f0a35e', primary: '#f3c57c', secondary: '#f1e2b8', tertiary: '#dfe6e0' };
export class CityMap {
  constructor(data, terrain) {
    this.d = data; const z = data.zone[0]; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < z.length; i += 2) { x0 = Math.min(x0, z[i]); x1 = Math.max(x1, z[i]); z0 = Math.min(z0, z[i + 1]); z1 = Math.max(z1, z[i + 1]); } this.x0 = x0 - 350; this.z0 = z0 - 350; this.w = x1 - x0 + 700; this.h = z1 - z0 + 700;
    const s = this.s = 3600 / Math.max(this.w, this.h), c = this.img = document.createElement('canvas'); c.width = this.w * s; c.height = this.h * s; const g = c.getContext('2d'), poly = (p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo((p[i] - this.x0) * s, (p[i + 1] - this.z0) * s); };
    g.fillStyle = '#0f2327'; g.fillRect(0, 0, c.width, c.height); for (const q of data.zone) { poly(q); g.fillStyle = '#1a353a'; g.fill(); } g.lineCap = g.lineJoin = 'round'; for (const d of data.districts) if (/Allegria|Rabwa|Zed Park|golf/i.test(d.name)) { poly(d.p); g.fillStyle = '#23504299'; g.fill(); }
    const cls = data.roadClasses; for (const [a, b] of [[4, 8], [0, 4]]) for (const [k, w, , , , p] of data.roads) { if (k < a + (a ? 1 : 0) || k > b) continue; poly(p); g.strokeStyle = COL[cls[k]] || '#7f999a'; g.lineWidth = Math.max(COL[cls[k]] ? 3.2 : 1.5, w * s); g.stroke(); }
    this.big = document.querySelector('#bigmap canvas'); this.mini = document.getElementById('mini').getContext('2d');
  }
  drawMini(car) {
    const g = this.mini, S = 440, k = 1.05 / this.s * (1 - Math.min(.4, car.kmh / 500)); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0f2327'; g.fillRect(0, 0, S, S); g.translate(S / 2, S * .6); g.rotate(car.yaw + Math.PI); g.scale(k, k); g.drawImage(this.img, -(car.x - this.x0) * this.s, -(car.z - this.z0) * this.s);
    const R = car.yaw + Math.PI, c = Math.cos(R), sn = Math.sin(R); g.setTransform(1, 0, 0, 1, S / 2, S * .6); g.textAlign = 'center'; g.font = '600 21px system-ui,Arial'; for (const m of this.d.landmarks) { let x = (m.p[0] - car.x) * this.s * k, y = (m.p[1] - car.z) * this.s * k; [x, y] = [x * c - y * sn, x * sn + y * c]; const D = Math.hypot(x, y); if (D > 235) continue; g.fillStyle = '#e58a48'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); if (D < 150) { g.fillStyle = '#fff'; g.strokeStyle = '#0f2327'; g.lineWidth = 5; g.strokeText(m.sign, x, y - 13); g.fillText(m.sign, x, y - 13); } }
    g.fillStyle = '#fff'; g.strokeStyle = '#0b1a1d'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, -20); g.lineTo(13, 15); g.lineTo(0, 8); g.lineTo(-13, 15); g.closePath(); g.stroke(); g.fill();
  }
  fit() { const c = this.big, r = devicePixelRatio; c.width = c.clientWidth * r; c.height = c.clientHeight * r; this.f = Math.min(c.width / this.img.width, c.height / this.img.height) * .96; this.ox = (c.width - this.img.width * this.f) / 2; this.oy = (c.height - this.img.height * this.f) / 2; }
  drawBig(car) {
    this.fit(); const g = this.big.getContext('2d'), r = devicePixelRatio, P = (x, z) => [this.ox + (x - this.x0) * this.s * this.f, this.oy + (z - this.z0) * this.s * this.f]; g.fillStyle = '#0b1a1d'; g.fillRect(0, 0, this.big.width, this.big.height); g.imageSmoothingQuality = 'high'; g.drawImage(this.img, this.ox, this.oy, this.img.width * this.f, this.img.height * this.f);
    g.textAlign = 'center'; for (const m of this.d.landmarks) { const [x, y] = P(...m.p); g.fillStyle = '#e58a48'; g.beginPath(); g.arc(x, y, 5 * r, 0, 7); g.fill(); g.font = `600 ${13 * r}px system-ui,Arial`; g.strokeStyle = '#0b1a1d'; g.lineWidth = 4 * r; g.strokeText(m.sign, x, y - 9 * r); g.fillStyle = '#fff'; g.fillText(m.sign, x, y - 9 * r); }
    const [x, y] = P(car.x, car.z); g.save(); g.translate(x, y); g.rotate(Math.PI - car.yaw); g.scale(r, r); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
  pick(e) { const r = devicePixelRatio, b = this.big.getBoundingClientRect(); return [((e.clientX - b.left) * r - this.ox) / this.f / this.s + this.x0, ((e.clientY - b.top) * r - this.oy) / this.f / this.s + this.z0]; }
}
