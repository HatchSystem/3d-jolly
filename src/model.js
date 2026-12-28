import * as THREE from 'three';
import { body, parts, normal, openingDistance, armCenterX, armFree, armCrease, armSlit, SLIT_TOP, thumbCrease, faceRadius, clamp, lerp, smooth, px } from './shape.js';
import { surfaceNets } from './mesher.js';
import { createBones, createClips, weights, JOINTS } from './rig.js';
import { faceSkin, faceFeatures, EXPRESSIONS } from './face.js';
import { FUR_TILE } from './furtexture.js';

const FUR_DEPTH = 0.018; // 正本の輪郭は毛先なので、地肌はその分だけ内側に置く
const color = (hex) => new THREE.Color(hex);
const mulberry = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 脇・股・フードのふちに溜まる陰(0..1) */
function occlusion(f, x, y, z, n) {
  let o = 0, w = 1, sum = 0;
  for (const h of [0.012, 0.028, 0.055]) {
    o += w * clamp(f(x + n[0] * h, y + n[1] * h, z + n[2] * h) / h);
    sum += w; w *= 0.7;
  }
  return o / sum;
}

/** 顔のふちへの近さ(0..1)。開口部の内側に黒ずんだ線が出ないよう、陰を弱め法線を正面へ寄せる */
const rimness = (x, y, z) => (z > 0 && y > 0.5 ? Math.exp(-((Math.max(0, openingDistance(x, y) + 0.006) / 0.014) ** 2)) : 0);
function softenRim(n, k) {
  n.lerp(new THREE.Vector3(0, 0.25, 1), 0.7 * k).normalize();
  return n;
}

// 部位ごとに円筒展開したUVアトラス
function uvFor(part, x, y, z) {
  const T = Math.PI * 2;
  if (part === 0) return [0.5 + Math.atan2(x, z) / T, y, 0, 0, 0.6, 1];
  const left = x >= 0, ax = Math.abs(x), ox = left ? 0.8 : 0.6;
  if (part === 1) return [0.5 + Math.atan2(ax - armCenterX(y), z) / T, (y - 0.14) / 0.45, ox, 0.5, 0.2, 0.5];
  return [0.5 + Math.atan2(ax - px(62), z) / T, y / 0.25, ox, 0, 0.2, 0.5];
}

function buildBody(f, step, tint, fs = f) {
  const { position: P, index } = surfaceNets(f, [-0.47, -0.03, -0.36], [0.47, 1.03, 0.45], step);
  const n0 = P.length / 3, N = new Float32Array(P.length), ao = new Float32Array(n0), skin = [];
  for (let i = 0; i < n0; i++) {
    const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], n = normal(fs, ...p, 0.006);
    const k = rimness(...p);
    N.set(softenRim(new THREE.Vector3(...n), k).toArray(), 3 * i);
    ao[i] = lerp(occlusion(f, ...p, n), 0.8, k); skin.push(weights(...p));
  }
  // UVの継ぎ目だけ頂点を複製する
  const out = { p: [], n: [], c: [], uv: [], j: [], w: [], i: [] }, seen = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]];
    const c = [0, 1, 2].map((k) => (P[3 * v[0] + k] + P[3 * v[1] + k] + P[3 * v[2] + k]) / 3);
    const d = parts(...c), part = d.arm < d.torso && d.arm < d.leg ? 1 : d.leg < d.torso ? 2 : 0;
    const uv = v.map((i) => uvFor(part, P[3 * i], P[3 * i + 1], P[3 * i + 2]));
    const us = uv.map((u) => u[0]);
    if (Math.max(...us) - Math.min(...us) > 0.5) uv.forEach((u) => { if (u[0] < 0.5) u[0] = 1; });
    v.forEach((i, k) => {
      const u = uv[k], U = u[2] + clamp(u[0]) * u[4], V = u[3] + clamp(u[1]) * u[5];
      const key = `${i}/${U.toFixed(4)}/${V.toFixed(4)}`;
      let id = seen.get(key);
      if (id === undefined) {
        id = out.p.length / 3; seen.set(key, id);
        out.p.push(P[3 * i], P[3 * i + 1], P[3 * i + 2]); out.n.push(N[3 * i], N[3 * i + 1], N[3 * i + 2]);
        const s = lerp(0.86, 1, ao[i]);
        out.c.push(tint.r * s, tint.g * s ** 1.2, tint.b * s ** 1.45);
        out.uv.push(U, V); out.j.push(...skin[i].joints); out.w.push(...skin[i].weights);
      }
      out.i.push(id);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.c, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(out.j, 4));
  g.setAttribute('skinWeight', new THREE.Uint8BufferAttribute(out.w, 4, true));
  g.setIndex(out.i);
  return { geometry: g, P, N, ao, index };
}

// ---- 毛 -------------------------------------------------------------------------
// 下毛: 地肌に薄い層を重ね、細かい毛の模様で抜く(ビロードのような密度を出す)
// 上毛: 極細の三角形を1本ずつ植える(毛流れと、ふんわりした輪郭を出す)
const FUR_ROOT = color('#bfa686'), FUR_TIP = color('#e9dcc4');
// 足はお腹の陰に入るので、正本では暗く暖かい色に落ちている。光では再現しきれない分を毛の色に入れておく
const LEG_SHADE = [0.885, 0.825, 0.78], CREASE_SHADE = [0.6, 0.52, 0.43];
const multiply = (c, m, k) => { c.r *= lerp(1, m[0], k); c.g *= lerp(1, m[1], k); c.b *= lerp(1, m[2], k); return c; };
/** 正本にある、場所ごとの毛の色の濃淡(左右対称なものだけ)。c に掛ける */
function paint(c, x, y, z) {
  const p = parts(x, y, z), onArm = armFree(y) * smooth(-0.012, 0.012, p.torso - p.arm);
  multiply(c, LEG_SHADE, 1 - smooth(0.12, 0.185, y));
  c.multiplyScalar(1 + 0.075 * onArm);
  if (z > 0) c.multiplyScalar(1 - 0.075 * Math.exp(-((x / 0.17) ** 2)) * smooth(0.2, 0.42, y) * (1 - smooth(0.62, 0.66, y))); // あごの下から胸は、顔の陰で少し暗い
  return multiply(c, CREASE_SHADE, Math.min(1, armCrease(x, y, z) + 0.9 * thumbCrease(x, y, z)));
}
const grain = (x, y, z) => Math.sin(x * 61 + 3 * Math.sin(y * 23)) * Math.sin(y * 47 + 2 * Math.sin(z * 31)) * Math.sin(z * 53 + 2 * Math.sin(x * 29));
// 格子点の乱数をなめらかにつないだむら(-1..1)。正弦波と違って縞にならない
const hash = (i, j, k) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), c = w * w * (3 - 2 * w);
  const at = (di, dj, dk) => hash(i + di, j + dj, k + dk);
  const x0 = lerp(lerp(at(0, 0, 0), at(1, 0, 0), a), lerp(at(0, 1, 0), at(1, 1, 0), a), b), x1 = lerp(lerp(at(0, 0, 1), at(1, 0, 1), a), lerp(at(0, 1, 1), at(1, 1, 1), a), b);
  return 2 * lerp(x0, x1, c) - 1;
}
// 毛の房。毛流れに沿ってやや縦長の、不ぞろいなかたまり(-1.6..1.6 程度)
const tuft = (x, y, z) => 0.55 * noise(x * 110, y * 60, z * 110) + 1.7 * noise(x * 210 + 7, y * 100 + 3, z * 210 + 5);
// 房ごとの毛の傾き
const lean = (x, y, z) => noise(x * 70 + 31, y * 45 + 17, z * 70 + 11);
// 細い毛束の濃淡。縦に長い筋になる
const wisp = (x, y, z) => noise(x * 300 + 3, y * 70 + 9, z * 300 + 1);
// 毛束。近くの毛の先を束の中心へ寄せて、先のすぼまった房にする(正本の輪郭は、細い毛ではなく小さな房でできている)
const TUFT = 0.011;
function tuftCell(p, out) {
  const i = Math.floor(p.x / TUFT), j = Math.floor(p.y / TUFT), k = Math.floor(p.z / TUFT);
  out.set((i + 0.5 + 0.6 * (hash(i, j, k) - 0.5)) * TUFT, (j + 0.5 + 0.6 * (hash(j, k, i) - 0.5)) * TUFT, (k + 0.5 + 0.6 * (hash(k, i, j) - 0.5)) * TUFT);
  return hash(i + 17, j + 5, k + 11);
}
let _near = 0; // 直前の comb() で求めた「顔の切り抜きへの近さ」(0..1)
const swirl = (x, y, z) => Math.sin(x * 19 + 2 * Math.sin(y * 13 + z * 7)) * Math.sin(y * 17 + 2 * Math.sin(z * 15 + x * 5));
const _out = new THREE.Vector3();

/**
 * 毛流れ(面に沿う単位ベクトル)を flow に入れ、毛の長さの倍率を返す。
 * 基本は下向き。頭頂や足裏のように真上・真下を向いた面では、つむじのように外へ流す。
 */
function comb(p, n, flow, twist) {
  flow.set(0, -1, 0).addScaledVector(n, n.y);
  const steep = flow.length();
  if (steep < 0.6) {
    _out.set(p.x, 0, p.z + 0.015);
    if (p.y < 0.2) _out.x -= Math.sign(p.x) * 0.127; // 足裏は足の中心から
    if (_out.lengthSq() < 1e-8) _out.set(1, 0, 0);
    _out.addScaledVector(n, -_out.dot(n)).normalize();
    flow.lerp(_out, 1 - steep / 0.6);
  }
  let scale = lerp(0.55, 1, smooth(0.0, 0.07, p.y)); // 足もとは短く
  if (n.y < -0.5 && p.y < 0.03) scale *= 0.6; // 足裏は床に沈まないよう短く
  _near = 0;
  if (p.z > 0 && p.y > 0.5) { // 顔のまわりは外向きに、短く
    const near = Math.exp(-Math.max(0, openingDistance(p.x, p.y)) / 0.022);
    _near = Math.min(1, near * 1.3);
    flow.lerp(_out.set(p.x, p.y - 0.767, 0).normalize(), _near);
    scale *= 1 - 0.45 * near;
  }
  scale *= 1 - Math.max(0.65 * thumbCrease(p.x, p.y, p.z), 0.3 * armCrease(p.x, p.y, p.z)); // くぼみの毛は短くして、明るい毛先が線にならないようにする
  flow.addScaledVector(n, -flow.dot(n)).normalize().applyAxisAngle(n, twist * swirl(p.x, p.y, p.z) * (1 - _near)); // 切り抜きのふちでは毛を乱さず、肌にかぶらないようにする
  return scale;
}
const underFace = (x, y, z, r = 0.975) => z > 0 && y > 0.5 && faceRadius(x, y) < r;

function buildShells(f, step, layers, height, fs = f) {
  const { position: P, index } = surfaceNets(f, [-0.47, -0.03, -0.36], [0.47, 1.03, 0.45], step);
  const count = P.length / 3, N = new Float32Array(P.length), F = new Float32Array(P.length), H = new Float32Array(count), tone = new Float32Array(count), edge = new Float32Array(count).fill(1), onArm = new Uint8Array(count), skin = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3(), flow = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.fromArray(P, 3 * i);
    const g = normal(fs, p.x, p.y, p.z, 0.006), k = rimness(p.x, p.y, p.z);
    n.fromArray(g);
    H[i] = height * comb(p, n, flow, 0.5);
    if (p.z > 0 && p.y > 0.5) edge[i] = smooth(0.985, 1.05, faceRadius(p.x, p.y)); // 顔のふちは頂点アルファで毛をなだらかに消す
    tone[i] = lerp(0.86, 1, lerp(occlusion(f, p.x, p.y, p.z, g), 0.8, k)) * (1 + 0.025 * grain(p.x * 0.5, p.y * 0.5, p.z * 0.5) + 0.035 * tuft(p.x, p.y, p.z));
    softenRim(n, k).toArray(N, 3 * i); flow.toArray(F, 3 * i);
    skin.push(weights(p.x, p.y, p.z));
    const q = parts(p.x, p.y, p.z); onArm[i] = q.arm < q.torso ? 1 : 0;
  }
  // 面ごとに向きの近い軸から模様を投影する。模様は乱数なので継ぎ目は見えない
  const ids = new Map(), verts = [], tris = [];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (underFace((P[3 * a] + P[3 * b] + P[3 * c]) / 3, (P[3 * a + 1] + P[3 * b + 1] + P[3 * c + 1]) / 3, (P[3 * a + 2] + P[3 * b + 2] + P[3 * c + 2]) / 3, 0.95)) continue;
    if (onArm[a] + onArm[b] + onArm[c] === 1 || onArm[a] + onArm[b] + onArm[c] === 2) { if (P[3 * a + 1] < SLIT_TOP) continue; } // 腕と胴にまたがる毛は、腕を上げると伸びてしまう
    const m = [0, 1, 2].map((k) => Math.abs(N[3 * a + k] + N[3 * b + k] + N[3 * c + k])), axis = m[0] > m[1] && m[0] > m[2] ? 0 : m[1] > m[2] ? 1 : 2;
    for (const v of [a, b, c]) {
      const key = v * 3 + axis;
      if (!ids.has(key)) { ids.set(key, verts.length); verts.push([v, axis]); }
      tris.push(ids.get(key));
    }
  }
  const M = verts.length, pos = new Float32Array(M * layers * 3), nor = new Float32Array(M * layers * 3), uv = new Float32Array(M * layers * 2);
  const col = new Uint8Array(M * layers * 4), jo = new Uint8Array(M * layers * 4), we = new Uint8Array(M * layers * 4), idx = new Uint32Array(tris.length * layers), c = new THREE.Color();
  const g = new THREE.BufferGeometry();
  for (let L = 0; L < layers; L++) {
    const t = (L + 1) / layers, base = L * M;
    verts.forEach(([v, axis], k) => {
      const o = base + k, h = H[v];
      for (let q = 0; q < 3; q++) pos[3 * o + q] = P[3 * v + q] + N[3 * v + q] * h * t + F[3 * v + q] * h * 0.75 * t * t;
      pos[3 * o + 1] = Math.max(pos[3 * o + 1], 0.0003 + 0.0001 * L);
      nor.set(N.subarray(3 * v, 3 * v + 3), 3 * o);
      const [x, y, z] = [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
      uv.set(axis === 0 ? [z / FUR_TILE, y / FUR_TILE] : axis === 1 ? [x / FUR_TILE, z / FUR_TILE] : [x / FUR_TILE, y / FUR_TILE], 2 * o);
      paint(c.copy(FUR_ROOT).lerp(FUR_TIP, 0.55 + 0.45 * t).multiplyScalar(tone[v]), P[3 * v], P[3 * v + 1], P[3 * v + 2]); // 層ごとの色差は小さくして、遠目のちらつきを抑える
      col.set([c.r, c.g, c.b, edge[v]].map((x) => Math.round(clamp(x) * 255)), 4 * o);
      jo.set(skin[v].joints, 4 * o); we.set(skin[v].weights, 4 * o);
    });
    for (let k = 0; k < tris.length; k++) idx[L * tris.length + k] = base + tris[k];
    g.addGroup(L * tris.length, tris.length, L);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(jo, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(we, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** 上毛。裏から見ても法線が反転しないよう、表裏の三角形を両方持つ。lift は下毛に埋もれないための根元の高さ */
function buildStrands({ P, N, ao, index }, count, lift) {
  const rnd = mulberry(20261225), tris = index.length / 3, cdf = new Float64Array(tris);
  let area = 0;
  const v = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [v(index[3 * t]), v(index[3 * t + 1]), v(index[3 * t + 2])];
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const hidden = underFace((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3);
    area += hidden ? 0 : Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
    cdf[t] = area;
  }
  const pos = new Float32Array(count * 9), nor = new Float32Array(count * 9), col = new Uint8Array(count * 12);
  const jo = new Uint8Array(count * 12), we = new Uint8Array(count * 12), idx = new Uint32Array(count * 6), c = new THREE.Color();
  const n = new THREE.Vector3(), flow = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), r = new THREE.Vector3(), nn = new THREE.Vector3(), cc = new THREE.Vector3();

  for (let s = 0; s < count; s++) {
    const target = rnd() * area;
    let lo = 0, hi = tris - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < target) lo = m + 1; else hi = m; }
    let a = rnd(), b = rnd();
    if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const w = [1 - a - b, a, b], I = [0, 1, 2].map((k) => index[3 * lo + k]);
    const mix = (A, k) => w[0] * A[3 * I[0] + k] + w[1] * A[3 * I[1] + k] + w[2] * A[3 * I[2] + k];
    p.set(mix(P, 0), mix(P, 1), mix(P, 2)); n.set(mix(N, 0), mix(N, 1), mix(N, 2)).normalize();
    const shade = w[0] * ao[I[0]] + w[1] * ao[I[1]] + w[2] * ao[I[2]];
    const clump = grain(p.x, p.y, p.z), lock = tuft(p.x, p.y, p.z) / 1.6, upright = rnd() < 0.36, scale = comb(p, n, flow, 0.4 + 0.2 * clump);
    const sk = weights(p.x, p.y, p.z);
    const calm = 1 - _near, tl = tuftCell(p, cc);
    const len = (upright ? 0.0125 : 0.02) * lerp(0.75, 1.2, rnd()) * (1 + 0.15 * clump + 0.3 * lock) * lerp(0.86, 1.14, tl) * scale;
    flow.applyAxisAngle(n, 0.4 * lean(p.x, p.y, p.z) * calm); // 房ごとに向きをばらつかせ、毛束が重なって見えるようにする
    if (upright) dir.copy(n).multiplyScalar(0.9).addScaledVector(flow, 0.45); else dir.copy(n).multiplyScalar(0.42 + 0.14 * lock).addScaledVector(flow, 0.9);
    dir.x += (rnd() - 0.5) * 0.3; dir.y += (rnd() - 0.5) * 0.3; dir.z += (rnd() - 0.5) * 0.3;
    dir.normalize();
    p.addScaledVector(n, lift * scale * lerp(0.5, 0.9, rnd()));
    r.copy(p).addScaledVector(dir, len);
    cc.sub(p); cc.addScaledVector(n, -cc.dot(n)); r.addScaledVector(cc, (upright ? 0.45 : 0.75) * calm); // 毛先を束の中心へ寄せる
    side.crossVectors(dir, n).normalize().applyAxisAngle(dir, (rnd() - 0.5) * 1.8).multiplyScalar((upright ? 0.0004 : 0.00056) * lerp(0.7, 1.3, rnd()));
    r.y = Math.max(r.y, 0.0012); p.y = Math.max(p.y, 0.0008);

    const o = s * 9;
    p.clone().add(side).toArray(pos, o); p.clone().sub(side).toArray(pos, o + 3); r.toArray(pos, o + 6);
    // 法線は地肌寄りにして、面としてやわらかく陰影をつける
    nn.copy(n).addScaledVector(dir, 0.18).addScaledVector(cc, (-0.75 / TUFT) * calm).normalize(); // 房ごとに小さな丸みをつけ、光で房が見えるようにする
    for (let k = 0; k < 3; k++) nn.toArray(nor, o + 3 * k);
    const v0 = lerp(0.985, 1.015, rnd()) + 0.012 * clump + 0.1 * lock + 0.16 * wisp(p.x, p.y, p.z) + 0.1 * (tl - 0.5), sh = lerp(0.86, 1, shade);
    [0.62, 0.62, 1.06].forEach((t, k) => {
      paint(c.copy(FUR_ROOT).lerp(FUR_TIP, t).multiplyScalar(v0 * sh), p.x, p.y, p.z);
      col.set([c.r, c.g * lerp(0.95, 1, shade), c.b * lerp(0.86, 1, shade), 1].map((x) => Math.round(clamp(x) * 255)), s * 12 + 4 * k);
    });
    for (let k = 0; k < 3; k++) { jo.set(sk.joints, s * 12 + 4 * k); we.set(sk.weights, s * 12 + 4 * k); }
    const f = s * 3;
    idx.set([f, f + 1, f + 2, f, f + 2, f + 1], s * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(jo, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(we, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const SHELLS = 10, SHELL_HEIGHT = 0.0115;

export function buildCharacter({ fur = 200000, step = 0.0078 } = {}) {
  // 脇の下では毛が押しつぶされるので、地肌を引っこめずに腕と胴を密着させる
  const f = fur ? (x, y, z) => body(x, y, z) + FUR_DEPTH * smooth(0, 0.03, y) * (1 - 0.85 * smooth(0.215, 0.27, y) * armCrease(x, y, z)) : (x, y, z) => body(x, y, z);
  const split = (half) => (x, y, z) => Math.max(f(x, y, z), armSlit(x, y, z, half));
  const fs = (x, y, z) => body(x, y, z, true) + (fur ? FUR_DEPTH * smooth(0, 0.03, y) : 0);
  const group = new THREE.Group();
  group.name = 'Jolly';
  const bones = createBones();
  group.add(bones[0]);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const skinned = (name, geometry, material) => {
    const m = new THREE.SkinnedMesh(geometry, Object.assign(material, { name }));
    m.name = name;
    group.add(m);
    m.bind(skeleton, new THREE.Matrix4());
  };

  const base = buildBody(split(0.0068), step, color(fur ? '#c9b295' : '#e6d5b8'), fs);
  skinned('Body', base.geometry, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, sheen: fur ? 0 : 0.6, sheenRoughness: 0.6, sheenColor: color('#fff0d8') }));
  if (fur) {
    const pile = (name, extra) => new THREE.MeshPhysicalMaterial({ name, vertexColors: true, roughness: 1, sheen: 0.12, sheenRoughness: 0.6, sheenColor: color('#fff0da'), ...extra });
    // 層が上がるほどしきい値を上げ、毛を先細りにする(模様は書き出し時に埋め込む)
    const shells = Array.from({ length: SHELLS }, (_, L) => pile(`FurShell_${L + 1}`, { alphaTest: 0.06 + 0.86 * (L / (SHELLS - 1)) ** 1.15 }));
    const under = new THREE.SkinnedMesh(buildShells(split(0.008), 0.011, SHELLS, SHELL_HEIGHT, fs), shells);
    under.name = 'Fur_Under';
    group.add(under);
    under.bind(skeleton, new THREE.Matrix4());
    skinned('Fur', buildStrands(base, fur, SHELL_HEIGHT * 0.6), pile('Fur'));
  }

  const head = bones.find((b) => b.name === 'Head');
  const origin = new THREE.Vector3(...JOINTS.Head.slice(1));
  const add = (name, geometry, material) => {
    const m = new THREE.Mesh(geometry, Object.assign(material, { name }));
    m.name = name;
    head.add(m);
    return m;
  };
  add('Face_Skin', faceSkin(origin), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, specularIntensity: 0.15, sheen: 0.5, sheenRoughness: 0.8, sheenColor: color('#ffe9d2') })); // つやのないスエード調
  const features = add('Face_Features', faceFeatures(origin), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, specularIntensity: 0.35 }));
  features.updateMorphTargets();
  const names = Object.keys(EXPRESSIONS);
  return { group, clips: createClips(names.length, names.indexOf('Blink')) };
}
