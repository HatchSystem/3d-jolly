import { normal } from './shape.js';

/** SDF を Surface Nets で閉じたメッシュにし、頂点を等値面へ投影する */
export function surfaceNets(f, min, max, h) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / h) + 1);
  const [nx, ny, nz] = n;
  const id = (i, j, k) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    val[id(i, j, k)] = f(min[0] + i * h, min[1] + j * h, min[2] + k * h);

  const cell = new Int32Array(val.length).fill(-1);
  const pos = [];
  const corners = [];
  for (let c = 0; c < 8; c++) corners.push([c & 1, (c >> 1) & 1, (c >> 2) & 1]);
  const edges = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);

  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = corners.map(([a, b, c]) => val[id(i + a, j + b, k + c)]);
    let s = [0, 0, 0], m = 0;
    for (const [a, b] of edges) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      for (let q = 0; q < 3; q++) s[q] += corners[a][q] + (corners[b][q] - corners[a][q]) * t;
      m++;
    }
    if (!m) continue;
    cell[id(i, j, k)] = pos.length / 3;
    let p = [min[0] + (i + s[0] / m) * h, min[1] + (j + s[1] / m) * h, min[2] + (k + s[2] / m) * h];
    const o = p.slice();
    for (let it = 0; it < 4; it++) {
      const d = f(...p), g = normal(f, ...p);
      p = p.map((c, q) => c - g[q] * d * 0.8);
    }
    if (Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) > h * 0.6) p = o;
    pos.push(...p);
  }

  const index = [];
  const quad = (a, b, c, d, flip) => (flip ? index.push(a, c, b, a, d, c) : index.push(a, b, c, a, c, d));
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = val[id(i, j, k)] < 0;
    if (a !== val[id(i + 1, j, k)] < 0) quad(cell[id(i, j - 1, k - 1)], cell[id(i, j, k - 1)], cell[id(i, j, k)], cell[id(i, j - 1, k)], !a);
    if (a !== val[id(i, j + 1, k)] < 0) quad(cell[id(i - 1, j, k - 1)], cell[id(i - 1, j, k)], cell[id(i, j, k)], cell[id(i, j, k - 1)], !a);
    if (a !== val[id(i, j, k + 1)] < 0) quad(cell[id(i - 1, j - 1, k)], cell[id(i, j - 1, k)], cell[id(i, j, k)], cell[id(i - 1, j, k)], !a);
  }
  return { position: new Float32Array(pos), index: new Uint32Array(index) };
}
