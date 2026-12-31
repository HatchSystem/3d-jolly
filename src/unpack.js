// 公開用に詰めたモデルを、元と同じ並びの GLB に戻す。詰める側は scripts/pack.mjs
// 数値は「予測との差」にして、桁(バイト)ごとに並べてある。似た値が続くので gzip がよく効く
export const TYPES = { 1: [Uint8Array, 255], 2: [Uint16Array, 65535], 4: [Uint32Array, 4294967295] };

/** i 番目の値の予測。group: 毛1本の頂点数 / lag: 何個前を見るか(毛の層なら1つ下の層) / bend: 2つ前からの変化も続くとみなす */
export function predict(x, i, { group, lag, bend }) {
  const k = i % group;
  if (k) return x[i - k];
  if (i < lag) return i >= group ? x[i - group] : 0;
  return bend && i >= 2 * lag ? 2 * x[i - lag] - x[i - 2 * lag] : x[i - lag];
}

export function unpack(buffer) {
  const size = new DataView(buffer).getUint32(0, true), { json, views, length } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const text = new TextEncoder().encode(json), pad = (4 - (text.length % 4)) % 4, start = 28 + text.length + pad;
  const glb = new ArrayBuffer(start + length), head = new DataView(glb), bytes = new Uint8Array(glb), data = new Uint8Array(buffer);
  bytes.fill(32, 20, start - 8).set(text, 20);
  [0x46546c67, 2, glb.byteLength, text.length + pad, 0x4e4f534a].forEach((v, i) => head.setUint32(4 * i, v, true));
  head.setUint32(start - 8, length, true); head.setUint32(start - 4, 0x004e4942, true);
  let at = 4 + size;
  for (const v of views) {
    if (v.like !== undefined) { // 前に出た面の並びに、頂点番号を足しただけのもの(毛の層)
      const from = new Uint32Array(glb, start + views[v.like].offset, v.count), to = new Uint32Array(glb, start + v.offset, v.count);
      for (let i = 0; i < v.count; i++) to[i] = from[i] + v.add;
      continue;
    }
    if (!v.width) { bytes.set(data.subarray(at, at + v.length), start + v.offset); at += v.length; continue; }
    const { width, parts, count, group, scale } = v, x = new TYPES[width][0](count);
    const out = scale ? new Float32Array(glb, start + v.offset, count * parts) : new TYPES[width][0](glb, start + v.offset, count * parts);
    for (let c = 0; c < parts; c++) {
      x.fill(0);
      for (let k = 0; k < group; k++) for (let b = 0; b < width; b++) for (let i = k; i < count; i += group) x[i] |= data[at++] << (8 * b);
      for (let i = 0; i < count; i++) { const r = x[i]; x[i] = predict(x, i, v) + ((r >>> 1) ^ -(r & 1)); }
      if (scale) for (let i = 0; i < count; i++) out[i * parts + c] = (x[i] + scale[c][0]) * scale[c][1];
      else for (let i = 0; i < count; i++) out[i * parts + c] = x[i];
    }
  }
  return glb;
}
