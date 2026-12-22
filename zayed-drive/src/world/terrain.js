// Real elevation of Sheikh Zayed on a 25 m triangle grid (see tools/build_map.py).
export class Terrain {
  constructor(grid, buffer) {
    Object.assign(this, grid);
    this.h = new Float32Array(grid.nx * grid.nz);
    const src = new Uint16Array(buffer);
    for (let i = 0; i < src.length; i++) this.h[i] = src[i] / 100;
  }
  at(i, j) {
    i = i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i; j = j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j;
    return this.h[j * this.nx + i];
  }
  // Exact height of the rendered triangles. The diagonal must match tri_tiles() in build_map.py.
  height(x, z) {
    const u = (x - this.x0) / this.cell, v = (z - this.z0) / this.cell, i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j;
    const b = this.at(i + 1, j), c = this.at(i, j + 1);
    if (fx + fz <= 1) { const a = this.at(i, j); return a + fx * (b - a) + fz * (c - a); }
    const d = this.at(i + 1, j + 1); return d + (1 - fx) * (c - d) + (1 - fz) * (b - d);
  }
  // Smooth slope (dh/dx, dh/dz), used for lighting normals and gravity.
  slope(x, z, out) {
    const u = (x - this.x0) / this.cell, v = (z - this.z0) / this.cell, i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j;
    const gx = (i, j) => this.at(i + 1, j) - this.at(i - 1, j), gz = (i, j) => this.at(i, j + 1) - this.at(i, j - 1);
    const mix = (f) => (f(i, j) * (1 - fx) + f(i + 1, j) * fx) * (1 - fz) + (f(i, j + 1) * (1 - fx) + f(i + 1, j + 1) * fx) * fz;
    out[0] = mix(gx) / (2 * this.cell); out[1] = mix(gz) / (2 * this.cell);
    return out;
  }
}
