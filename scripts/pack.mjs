// GLB を公開ページ用に小さく詰める。戻す側は src/unpack.js
import { gzipSync } from 'node:zlib';
import { TYPES, predict } from '../src/unpack.js';

const PARTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, WIDTH = { 5121: 1, 5123: 2, 5125: 4, 5126: 2 };
// 小数を何段階に丸めるか(ビット)。位置は身長の約6万分の1、向きと色は画面の256段階より十分細かい
const BITS = { POSITION: 16, TEXCOORD_0: 16, NORMAL: 12, COLOR_0: 12 };

export function pack(glb) {
  const size = glb.readUInt32LE(12), text = glb.toString('utf8', 20, 20 + size).trimEnd(), json = JSON.parse(text), bin = glb.subarray(28 + size);
  const { bufferViews, accessors } = json, use = new Map();
  for (const { name, primitives } of json.meshes) for (const p of primitives) {
    for (const set of [p.attributes, ...(p.targets || [])]) for (const [key, a] of Object.entries(set)) use.set(accessors[a].bufferView, { a: accessors[a], key, name });
    use.set(accessors[p.indices].bufferView, { a: accessors[p.indices], key: 'INDEX', name });
  }
  const bytes = (i) => Buffer.from(bin.subarray(bufferViews[i].byteOffset || 0, (bufferViews[i].byteOffset || 0) + bufferViews[i].byteLength)); // 写しにして、4バイト境界にそろえる
  const array = (i, T) => { const b = Uint8Array.from(bytes(i)); return new T(b.buffer); };

  // 上毛は1本ずつ独立しているので、近い毛が続くように並べ替える
  const order = (positions) => {
    const spread = (v) => { let r = 0; for (let b = 0; b < 10; b++) r += ((v >> b) & 1) * 8 ** b; return r; };
    const key = Float64Array.from({ length: positions.length / 9 }, (_, s) => [0, 1, 2].reduce((sum, c) => sum + spread(Math.round((positions[9 * s + c] + 0.5) * 600)) * 2 ** c, 0));
    return Uint32Array.from(key.keys()).sort((a, b) => key[a] - key[b]);
  };
  let strands, layerIndex;
  const views = [], chunks = [];
  bufferViews.forEach((bv, i) => {
    const u = use.get(i), offset = bv.byteOffset || 0;
    if (!u) { views.push({ offset, length: bv.byteLength }); return chunks.push(bytes(i)); }
    const { a, key, name } = u, parts = PARTS[a.type], width = WIDTH[a.componentType], count = a.count, float = a.componentType === 5126;
    if (bv.byteLength !== count * parts * (float ? 4 : width)) throw new Error(`${name} ${key}: 詰められない並び`);
    let values = array(i, float ? Float32Array : TYPES[width][0]);
    const fur = name === 'Fur' && key !== 'INDEX';
    if (fur) {
      strands ||= order(values); // 最初に来るのは POSITION
      const n = 3 * parts, sorted = new values.constructor(values.length);
      strands.forEach((s, k) => sorted.set(values.subarray(n * s, n * s + n), n * k));
      values = sorted;
    }
    if (name.startsWith('Fur_Under') && key === 'INDEX') {
      const first = layerIndex, add = first && values[0] - first.values[0];
      if (first && first.values.length === count && values.every((v, k) => v === first.values[k] + add)) return views.push({ offset, count, like: first.i, add });
      layerIndex = { i, values };
    }
    const scale = float ? [] : undefined, columns = [];
    for (let c = 0; c < parts; c++) {
      const col = Float64Array.from({ length: count }, (_, k) => values[k * parts + c]);
      if (float) {
        const lo = col.reduce((m, v) => Math.min(m, v), Infinity), hi = col.reduce((m, v) => Math.max(m, v), -Infinity), step = (hi - lo) / (2 ** BITS[key] - 2) || Math.abs(lo) || 1, base = Math.floor(lo / step); // 0 は 0 のまま戻るようにする
        scale.push([base, step]);
        for (let k = 0; k < count; k++) col[k] = Math.round(col[k] / step) - base;
      }
      columns.push(TYPES[width][0].from(col));
    }
    const layer = name.startsWith('Fur_Under') && key !== 'INDEX' ? count / 8 : 0;
    const tries = fur ? [{ group: 3, lag: 3 }] : layer ? [{ group: 1, lag: layer }, { group: 1, lag: layer, bend: true }] : [1, 3, 6].map((lag) => ({ group: 1, lag }));
    const best = tries.map((how) => {
      const out = Buffer.alloc(count * parts * width), bits = 32 - 8 * width;
      let at = 0;
      for (const x of columns) {
        const r = new Uint32Array(count);
        for (let k = 0; k < count; k++) { const d = ((x[k] - predict(x, k, how)) << bits) >> bits; r[k] = (d << 1) ^ (d >> 31); }
        for (let k = 0; k < how.group; k++) for (let b = 0; b < width; b++) for (let j = k; j < count; j += how.group) out[at++] = r[j] >>> (8 * b);
      }
      return { how, out, size: gzipSync(out).length };
    }).sort((p, q) => p.size - q.size)[0];
    views.push({ offset, width, parts, count, scale, ...best.how });
    chunks.push(best.out);
  });
  const head = Buffer.from(JSON.stringify({ json: text, views, length: bin.length })), n = Buffer.alloc(4);
  n.writeUInt32LE(head.length);
  return gzipSync(Buffer.concat([n, head, ...chunks]), { level: 9 });
}
