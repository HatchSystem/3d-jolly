import { normal } from './shape.js';

// 格子の角は x=1 y=2 z=4 のビットで表す
const AXES = [1, 2, 4], CORNERS = Array.from({ length: 8 }, (_, c) => AXES.map((b) => (c & b ? 1 : 0)));
const EDGES = [], EDGE = [];
for (let a = 0; a < 8; a++) for (const bit of AXES) if (!(a & bit)) { EDGE[a * 8 + (a | bit)] = EDGE[(a | bit) * 8 + a] = EDGES.length; EDGES.push([a, a | bit]); }
// 格子の6つの面を、辺を一周する順に並べる(前半3つが手前、後半3つが奥の面)
const FACES = [0, 1].flatMap((far) => AXES.map((q) => {
  const [u, v] = AXES.filter((b) => b !== q), c = [0, u, u | v, v].map((b) => b + far * q);
  return { corner: c[0], edges: c.map((a, i) => EDGE[a * 8 + c[(i + 1) % 4]]) };
}));
const isCut = (code, e) => ((code >> EDGES[e][0]) ^ (code >> EDGES[e][1])) & 1;

const known = new Map();
/** 格子を通る面の切り口をたどり、どの辺がどの輪に入るかを返す。code は内側にある角、swap はつなぎ方を逆にする面(どちらもビット) */
function loops(code, swap = 0) {
  const key = code + swap * 256;
  if (known.has(key)) return known.get(key);
  const link = EDGES.map(() => []), loop = EDGES.map(() => -1);
  FACES.forEach(({ corner, edges }, k) => {
    const cut = edges.filter((e) => isCut(code, e));
    if (cut.length === 4 && ((code >> corner) ^ (swap >> k)) & 1) cut.unshift(cut.pop()); // 4辺とも切れる面では、内側の角を囲む2辺ずつをつなぐ
    for (let i = 0; i < cut.length; i += 2) { link[cut[i]].push(cut[i + 1]); link[cut[i + 1]].push(cut[i]); }
  });
  let count = 0;
  for (let s = 0; s < 12; s++) {
    if (!link[s].length || loop[s] >= 0) continue;
    for (let e = s; e !== undefined; e = link[e].find((o) => loop[o] < 0)) loop[e] = count;
    count++;
  }
  known.set(key, { loop, count });
  return known.get(key);
}

/** SDF を Surface Nets で閉じたメッシュにし、頂点を等値面へ投影する */
export function surfaceNets(f, min, max, h) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / h) + 1);
  const [nx, ny, nz] = n;
  const id = (i, j, k) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz);
  const at = (i, j, k) => f(min[0] + i * h, min[1] + j * h, min[2] + k * h);
  // 形の計算が重いので、まず4点ごとのかたまりの中心だけを見て、面から十分に遠ければ全部その値にする(遠い所は内か外かしか使わない)
  const far = 3 * 1.5 * Math.sqrt(3) * h; // かたまりの半径の3倍
  for (let K = 0; K < nz; K += 4) for (let J = 0; J < ny; J += 4) for (let I = 0; I < nx; I += 4) {
    const mid = at(I + 1.5, J + 1.5, K + 1.5), skip = Math.abs(mid) > far;
    for (let k = K; k < Math.min(K + 4, nz); k++) for (let j = J; j < Math.min(J + 4, ny); j++) for (let i = I; i < Math.min(I + 4, nx); i++) val[id(i, j, k)] = skip ? mid : at(i, j, k);
  }

  const code = new Uint8Array(val.length), first = new Int32Array(val.length), swap = new Map(), offset = CORNERS.map((c) => id(...c));
  const each = (visit) => { for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) visit(id(i, j, k), i, j, k); };
  each((c) => { for (let a = 0; a < 8; a++) if (val[c + offset[a]] < 0) code[c] |= 1 << a; });
  // 格子の中を2枚の面が通るところで頂点を1つにすると、面どうしが辺でくっつく(非多様体)ので、切り口の輪ごとに頂点を置く。
  // 隣り合う格子が、どちらも1つの輪で同じ面を2度通るときは、その面のつなぎ方を逆にして輪を分ける
  const twice = (c, k) => { const { edges } = FACES[k], { loop } = loops(code[c], swap.get(c)); return edges.every((e) => isCut(code[c], e)) && loop[edges[0]] === loop[edges[2]]; };
  each((c) => {
    if (code[c] === 0 || code[c] === 255) return;
    AXES.forEach((q, k) => {
      const d = c + offset[q];
      if (twice(c, k + 3) && twice(d, k)) { swap.set(c, swap.get(c) | (8 << k)); swap.set(d, swap.get(d) | (1 << k)); }
    });
  });

  const pos = [];
  each((c, i, j, k) => {
    if (code[c] === 0 || code[c] === 255) return;
    const { loop, count } = loops(code[c], swap.get(c));
    first[c] = pos.length / 3;
    for (let u = 0; u < count; u++) {
      const s = [0, 0, 0];
      let m = 0;
      EDGES.forEach(([a, b], e) => {
        if (loop[e] !== u) return;
        const va = val[c + offset[a]], t = va / (va - val[c + offset[b]]);
        for (let q = 0; q < 3; q++) s[q] += CORNERS[a][q] + (CORNERS[b][q] - CORNERS[a][q]) * t;
        m++;
      });
      let p = [min[0] + (i + s[0] / m) * h, min[1] + (j + s[1] / m) * h, min[2] + (k + s[2] / m) * h];
      const o = p.slice();
      for (let it = 0; it < 4; it++) {
        const d = f(...p), g = normal(f, ...p);
        p = p.map((v, q) => v - g[q] * d * 0.8);
      }
      if (Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) > h * 0.6) p = o;
      pos.push(...p);
    }
  });

  const index = [];
  const quad = (a, b, c, d, flip) => (flip ? index.push(a, c, b, a, d, c) : index.push(a, b, c, a, c, d));
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const g = id(i, j, k), a = val[g] < 0;
    AXES.forEach((q, t) => {
      if (a === val[g + offset[q]] < 0) return;
      // 辺を囲む4つの格子それぞれで、この辺を含む輪の頂点を選ぶ
      const [u, v] = [AXES[(t + 1) % 3], AXES[(t + 2) % 3]];
      quad(...[u | v, v, 0, u].map((b) => { const c = g - offset[b]; return first[c] + loops(code[c], swap.get(c)).loop[EDGE[b * 8 + (b | q)]]; }), !a);
    });
  }
  return { position: new Float32Array(pos), index: new Uint32Array(index) };
}
