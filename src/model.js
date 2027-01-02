import * as THREE from 'three';
import { body, parts, normal, openingDistance, armCenterX, armFree, armCrease, armSlit, thumbCrease, faceRadius, hem, clamp, lerp, smooth, px } from './shape.js';
import { surfaceNets } from './mesher.js';
import { createBones, createClips, weights, JOINTS } from './rig.js';
import { faceSkin, faceFeatures, faceBlush, EXPRESSIONS } from './face.js';
import { FUR_TILE } from './furtexture.js';
import { tone as toneAt } from './tone.js';

const SOLE_DEPTH = 0.0025; // 足裏の地肌を浮かせ、短い毛が床との間に収まるようにする
const furDepth = (y) => lerp(SOLE_DEPTH, FUR_DEPTH, smooth(0, 0.03, y));
const FUR_DEPTH = 0.0145; // 正本の輪郭は毛先なので、地肌はその分だけ内側に置く
const color = (hex) => new THREE.Color(hex);
const mulberry = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * くぼみの陰(毛の色に掛ける倍率)。SDF を粗い格子に写し、毛先の高さから四方へ光線を飛ばして、開けている割合を求める。
 * 腕を上げたときに脇の陰がしみのように残らないよう、胴には腕の遮蔽を入れず、腕の内側もごく淡くする(濃い陰は描く側がその場で付ける)
 */
let _open;
function occlusion(x, y, z, n) {
  _open ??= openness();
  const p = parts(x, y, z), arm = armFree(y) * smooth(-0.012, 0.012, p.torso - p.arm);
  const trunk = _open(0, 0.3, x, y, z, n);
  const chin = z > 0 ? 0.12 * Math.exp(-((x / 0.19) ** 2)) * smooth(0.42, 0.6, y) * (1 - smooth(0.62, 0.66, y)) : 0; // あごの下は、張り出した顔の陰で少し暗い
  const rim = z > 0 && y > 0.5 ? Math.exp(-((Math.max(0, openingDistance(x, y)) / 0.03) ** 2)) : 0; // 切り抜きのふちに黒ずんだ線を出さない
  const deep = 1 + 0.5 * (1 - smooth(0.12, 0.185, y)); // 足はお腹の真下で、上からの光がほとんど届かない
  const paint = toneAt(x, y, z);
  return SHADE.map((k, q) => paint[q] * lerp(trunk, 1, rim) ** (k * deep * (1 - arm)) * (arm > 0 ? _open(1, 0.09, x, y, z, n) ** (k * ARM_SHADE * arm) : 1) * (1 - chin) * (1 + 0.1 * arm) * (1 - THUMB_SHADE[q] * thumbCrease(x, y, z))); // 正本の腕は、胴より少し明るい
}
const THUMB_SHADE = [0.27, 0.33, 0.4];
function openness() {
  const lo = [-0.47, -0.03, -0.36], h = 0.0125, nx = 77, ny = 86, nz = 66;
  const grid = [new Float32Array(nx * ny * nz), new Float32Array(nx * ny * nz)]; // [胴と足, 腕も含む全身]
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
    const p = parts(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
    grid[0][q] = Math.min(p.torso, p.leg); grid[1][q] = Math.min(grid[0][q], p.arm);
  }
  const rays = Array.from({ length: 128 }, (_, i) => { const y = 1 - (2 * i + 1) / 128, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [r * Math.cos(a), y, r * Math.sin(a)]; });
  const at = (G, x, y, z) => {
    const a = (x - lo[0]) / h, b = (y - lo[1]) / h, c = (z - lo[2]) / h, i = Math.floor(a), j = Math.floor(b), k = Math.floor(c);
    if (i < 0 || j < 0 || k < 0 || i > nx - 2 || j > ny - 2 || k > nz - 2) return 1;
    const u = a - i, v = b - j, w = c - k, q = i + nx * (j + ny * k), r = q + nx * ny;
    const s = (o) => (G[o] * (1 - u) + G[o + 1] * u) * (1 - v) + (G[o + nx] * (1 - u) + G[o + nx + 1] * u) * v;
    return s(q) * (1 - w) + s(r) * w;
  };
  // g: 遮るものの格子, reach: 遮蔽の届く距離
  return (g, reach, x, y, z, n) => {
    const d0 = at(grid[g], x + n[0] * FUR_DEPTH, y + n[1] * FUR_DEPTH, z + n[2] * FUR_DEPTH), off = FUR_DEPTH + clamp(0.004 - d0, 0, 0.02); // 面のなめらかなつなぎ目で、始点が中に埋もれないようにする
    let open = 0, sum = 0;
    for (const [a, b, c] of rays) {
      const w = a * n[0] + b * n[1] + c * n[2];
      if (w <= 0) continue;
      sum += w;
      let t = 0.012, hit = 0;
      while (t < reach) {
        const d = at(grid[g], x + n[0] * off + a * t, y + n[1] * off + b * t, z + n[2] * off + c * t);
        if (d < 0.001 && t > 0.02) { hit = 1 - (t / reach) ** 2; break; }
        t += Math.max(d, 0.008);
      }
      open += w * (1 - hit);
    }
    return lerp(0.1, 1, open / sum); // 毛は光を通すので、触れ合っていても真っ暗にはならない
  };
}

/** 顔のふちへの近さ(0..1)。光と反対を向く内側が灰色に沈まないよう、法線を正面へ寄せ、陰は正本と同じ暖かい色で少しだけつける */
const rimness = (x, y, z) => (z > 0 && y > 0.5 ? Math.exp(-((Math.max(0, openingDistance(x, y)) / 0.016) ** 2)) : 0), RIM_AO = [0.916, 0.895, 0.86];
/** 足裏(0..1)。床に触れる面は、短くなめらかな起毛で少し濃い金茶(歩く正本) */
const soleness = (n, y) => smooth(0.45, 0.85, -n.y) * (1 - smooth(0.03, 0.05, y)), SOLE_SHADE = [1.03, 0.97, 0.86];
const HEM_SHADE = [1.03, 0.95, 0.86]; // 切り抜きのきわの毛は、肌の照り返しで金茶に寄る
function softenRim(n, k) {
  n.lerp(new THREE.Vector3(0, 0.25, 1), 0.88 * k).normalize();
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

function buildBody(f, step, tint, fs = f, inset = 0) {
  const { position: P, index } = surfaceNets(f, [-0.47, -0.03, -0.36], [0.47, 1.03, 0.45], step);
  const n0 = P.length / 3, N = new Float32Array(P.length), ao = new Float32Array(P.length), skin = [];
  for (let i = 0; i < n0; i++) {
    const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], n = normal(fs, ...p, 0.006);
    const k = rimness(...p);
    N.set(softenRim(new THREE.Vector3(...n), k).toArray(), 3 * i);
    ao.set(occlusion(...p, n).map((s, q) => lerp(s, RIM_AO[q], k)), 3 * i); skin.push(weights(...p));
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
        const sink = inset * smooth(0.25, 0.29, Math.abs(P[3 * i])); // ひじを深く曲げても、折り目で地肌が毛の上に出ないように腕の地肌だけ沈める
        out.p.push(...[0, 1, 2].map((k) => P[3 * i + k] - N[3 * i + k] * sink)); out.n.push(N[3 * i], N[3 * i + 1], N[3 * i + 2]);
        out.c.push(tint.r * ao[3 * i], tint.g * ao[3 * i + 1], tint.b * ao[3 * i + 2]);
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
// 下毛: 地肌に薄い層を重ね、縦長の毛束の模様で抜く(面全体に、密な束と谷の濃淡を出す)
// 上毛: 極細の三角形を1本ずつ植える。束に沿って寝る毛と、輪郭をぼかす短いうぶ毛の2役
const FUR_ROOT = color('#c7a88e'), FUR_TIP = color('#ebd9cb');
// 陰に入った毛は、光が毛の中で何度も跳ね返るので、暗いほど赤みと黄みが残る(r,g,b の効きの差)
const SHADE = [0.7, 1, 1.3], ARM_SHADE = 0.12;
const multiply = (c, m, k) => { c.r *= lerp(1, m[0], k); c.g *= lerp(1, m[1], k); c.b *= lerp(1, m[2], k); return c; };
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
// 毛の房のむら。毛流れに沿ってやや縦長の、不ぞろいなかたまり(-1.6..1.6 程度)
const tuft = (x, y, z) => 0.55 * noise(x * 110, y * 60, z * 110) + 1.7 * noise(x * 210 + 7, y * 100 + 3, z * 210 + 5);
// 毛束。いちばん近い束の種を、毛流れの方向にはゆるく測って選ぶ。毛先を種の筋へ寄せると、先のすぼまった縦長の束が重なって並ぶ
const TUFT = 0.015, TUFT_LONG = 1.7;
/** 束の筋までの横のずれを out に入れ、[束の乱数, 筋からの離れ具合 0..1] を返す */
function tuftSeed(p, n, flow, out) {
  const long = TUFT_LONG + 2 * belly(p), i0 = Math.floor(p.x / TUFT), j0 = Math.floor(p.y / TUFT), k0 = Math.floor(p.z / TUFT);
  let best = 1e9, id = 0;
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (let k = k0 - 1; k <= k0 + 1; k++) {
    const h = hash(i, j, k), x = (i + h) * TUFT - p.x, y = (j + ((h * 977) % 1)) * TUFT - p.y, z = (k + ((h * 7919) % 1)) * TUFT - p.z;
    const a = x * flow.x + y * flow.y + z * flow.z, u = x * n.x + y * n.y + z * n.z, c = Math.max(0, x * x + y * y + z * z - a * a - u * u), d = c + (a * a) / (long * long) + 0.25 * u * u;
    if (d < best) { best = d; id = h; out.set(x - a * flow.x - u * n.x, y - a * flow.y - u * n.y, z - a * flow.z - u * n.z); }
  }
  return [(id * 31337) % 1, Math.min(1, out.length() / (0.55 * TUFT))];
}
/** お腹の正面(0..1)。正本では、ここの毛は縦にそろった長めの束になって見える */
const belly = (p) => smooth(0, 0.1, p.z) * smooth(0.12, 0.16, p.y) * (1 - smooth(0.4, 0.5, p.y)) * (1 - smooth(0.2, 0.27, Math.abs(p.x)));
/** お腹の正面の、縦に細長い淡い濃淡(1を中心に上下)。強くすると動かしたときに明滅する */
const streak = (p) => 1 + 0.11 * belly(p) * noise(p.x * 230, p.y * 30, p.z * 40);
const WAVE = 0.9, HAND_FUR = 0.6;
let _near = 0; // 直前の comb() で求めた「顔の切り抜きへの近さ」(0..1)
const _out = new THREE.Vector3();

/**
 * 毛流れ(面に沿う単位ベクトル)を flow に入れ、毛の長さの倍率を返す。
 * 基本は下向き。頭頂や足裏のように真上・真下を向いた面では、つむじのように外へ流す。
 */
function comb(p, n, flow) {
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
  scale *= 1 - 0.65 * soleness(n, p.y); // 足裏は床に沈まないよう短く
  if (Math.abs(p.x) > 0.27) scale *= lerp(HAND_FUR, 1, smooth(0.2, 0.3, p.y)); // 手先は短い毛で丸く見せ、親指の線を埋もれさせない
  _near = 0;
  if (p.z > 0 && p.y > 0.5) { // 顔のまわりは外向きに、短く
    const near = Math.exp(-Math.max(0, openingDistance(p.x, p.y)) / 0.022);
    _near = Math.min(1, near * 1.3);
    flow.lerp(_out.set(p.x, p.y - 0.767, 0).normalize(), _near);
    scale *= 1 - 0.52 * near;
  }
  if (p.z > 0) flow.lerp(_out.set(p.x, p.y - 0.73, 0).normalize(), 0.85 * smooth(0.4, 0.5, p.y) * (1 - smooth(0.53, 0.61, p.y)) * (1 - _near)); // 胸の毛は顔から放射状に外へ開く(あごのすぐ下は真下へ落ちる)
  flow.x -= 0.16 * n.x * (1 - smooth(0.36, 0.46, p.y)) * smooth(0.18, 0.24, p.y); // お腹の毛は面に沿って外へ開かず、ほぼ真下へ落ちる
  scale *= 1 - Math.max(0.8 * thumbCrease(p.x, p.y, p.z), 0.3 * armCrease(p.x, p.y, p.z)); // くぼみの毛は短くして、明るい毛先が線にならないようにする
  flow.addScaledVector(n, -flow.dot(n)).normalize();
  // 毛束がうねって重なるよう、流れをゆるく左右に振る(設定シートの毛の拡大図)。顔のきわと足裏はそろえたまま
  const wave = WAVE * (1 - 0.85 * belly(p)) * (noise(p.x * 34, p.y * 26, p.z * 34) + 0.6 * noise(p.x * 75 + 9, p.y * 60, p.z * 75)) * (1 - _near) * smooth(0.02, 0.08, p.y);
  return flow.applyAxisAngle(n, wave), scale;
}
// 足とお腹の下は、光が回りこまないぶん束の谷が深く見える(0..1)
const shadowed = (y) => 1 - smooth(0.13, 0.25, y);
const underFace = (x, y, z, r = 1) => z > 0 && y > 0.5 && faceRadius(x, y) < r;

function buildShells(f, step, layers, height, fs = f) {
  const { position: P, index } = surfaceNets(f, [-0.47, -0.03, -0.36], [0.47, 1.03, 0.45], step);
  const count = P.length / 3, N = new Float32Array(P.length), F = new Float32Array(P.length), H = new Float32Array(count), tone = new Float32Array(count), ao = new Float32Array(P.length), edge = new Float32Array(count).fill(1), valley = new Float32Array(count), sole = new Float32Array(count), skin = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3(), flow = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.fromArray(P, 3 * i);
    const g = normal(fs, p.x, p.y, p.z, 0.006), k = rimness(p.x, p.y, p.z);
    n.fromArray(g);
    const up = smooth(0.15, 0.8, n.y);
    H[i] = height * comb(p, n, flow) * (1 - 0.65 * _near) * (1 - 0.35 * up);
    if (p.z > 0 && p.y > 0.5) edge[i] = smooth(1, 1.09, faceRadius(p.x, p.y)); // 顔のふちは頂点アルファで毛をなだらかに消す。下毛は面が粗く、ふちまで残すと斜めから段が見える
    sole[i] = soleness(n, p.y);
    valley[i] = DEEP * (1 + 0.4 * shadowed(p.y)) * (1 - 0.85 * up) * (1 - 0.7 * soleness(n, p.y)); // 層が低いほど暗くして、束と束のあいだを谷に見せる
    ao.set(occlusion(p.x, p.y, p.z, g).map((s, q) => lerp(s, RIM_AO[q], k)), 3 * i);
    tone[i] = (1 + 0.025 * grain(p.x * 0.5, p.y * 0.5, p.z * 0.5) + 0.065 * (1 - 0.7 * up) * tuft(p.x, p.y, p.z)) * (1 + 0.05 * shadowed(p.y));
    softenRim(n, k).toArray(N, 3 * i); flow.toArray(F, 3 * i);
    skin.push(weights(p.x, p.y, p.z));
  }
  // 面ごとに向きの近い軸から模様を投影する。模様は乱数なので継ぎ目は見えない
  const ids = new Map(), verts = [], tris = [];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (underFace((P[3 * a] + P[3 * b] + P[3 * c]) / 3, (P[3 * a + 1] + P[3 * b + 1] + P[3 * c + 1]) / 3, (P[3 * a + 2] + P[3 * b + 2] + P[3 * c + 2]) / 3, 0.95)) continue;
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
      c.copy(FUR_ROOT).lerp(FUR_TIP, lerp(0.45, 0.97, t)).multiplyScalar(tone[v] * lerp(1 - valley[v], 1, t)); // 層ごとの色差は小さくして、遠目のちらつきを抑える
      multiply(c, HEM_SHADE, rimness(x, y, z) ** 2);
      multiply(c, SOLE_SHADE, sole[v]);
      col.set([c.r * ao[3 * v], c.g * ao[3 * v + 1], c.b * ao[3 * v + 2], edge[v]].map((x) => Math.round(clamp(x) * 255)), 4 * o);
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

// うぶ毛の割合 / 寝た毛の浮き / 束の丸み / 束の筋と谷の濃淡 / 根元の高さ(下毛の厚みに対して) / 根元の暗さ
const FUZZ = 0.8, LIFT = 0.18, ROUND = 0.6, TONE = 0.42, ROOT = 0.75, VALLEY = 0.1;

const ARM_BONES = new Set(Object.keys(JOINTS).flatMap((n, i) => (/Arm|Hand/.test(n) ? [i] : [])));
const RAISE = 1.6; // いちばん高く腕を上げる動き(ジャンプ)の角度
/** 腕を上げたとき、わきの下で皮が伸びて増える面積。その分だけ毛を足しておかないと、地肌が透ける */
function stretched(P, a, b, c) {
  const at = (i, up) => {
    const [x, y, z] = [P[3 * i], P[3 * i + 1], P[3 * i + 2]], m = x < 0 ? -1 : 1, { joints, weights: w } = weights(x, y, z);
    const arm = up * joints.reduce((s, j, k) => s + (ARM_BONES.has(j) ? w[k] / 255 : 0), 0), [, ax, ay] = JOINTS.Arm_L, u = x * m - ax, v = y - ay;
    return [lerp(u, u * Math.cos(RAISE) - v * Math.sin(RAISE), arm), lerp(v, u * Math.sin(RAISE) + v * Math.cos(RAISE), arm), z];
  };
  const area = (up) => { const [p, q, r] = [a, b, c].map((i) => at(i, up)), e = q.map((t, k) => t - p[k]), f = r.map((t, k) => t - p[k]); return Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]); };
  return Math.max(0, area(1) - area(0));
}

/** 上毛。裏から見ても法線が反転しないよう、表裏の三角形を両方持つ。lift は下毛に埋もれないための根元の高さ */
function buildStrands({ P, N, ao, index }, spread, lift) {
  const rnd = mulberry(20261225), tris = index.length / 3, cdf = new Float64Array(tris), cdfUp = new Float64Array(tris);
  let area = 0, grown = 0;
  const v = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [v(index[3 * t]), v(index[3 * t + 1]), v(index[3 * t + 2])];
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const hidden = underFace((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3);
    area += hidden ? 0 : Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
    cdf[t] = area;
    grown += Math.abs(a[0]) > 0.12 ? stretched(P, index[3 * t], index[3 * t + 1], index[3 * t + 2]) : 0;
    cdfUp[t] = grown;
  }
  const count = spread + Math.round((spread * grown) / area); // 増えた分(約3%)は、わきの下に足す毛
  const pos = new Float32Array(count * 9), nor = new Float32Array(count * 9), col = new Uint8Array(count * 12);
  const jo = new Uint8Array(count * 12), we = new Uint8Array(count * 12), idx = new Uint32Array(count * 6), c = new THREE.Color();
  const n = new THREE.Vector3(), flow = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), r = new THREE.Vector3(), nn = new THREE.Vector3(), cc = new THREE.Vector3();

  for (let s = 0; s < count; s++) {
    const under = s >= spread, sum = under ? cdfUp : cdf, target = rnd() * (under ? grown : area);
    let lo = 0, hi = tris - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < target) lo = m + 1; else hi = m; }
    let a = rnd(), b = rnd();
    if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const w = [1 - a - b, a, b], I = [0, 1, 2].map((k) => index[3 * lo + k]);
    const mix = (A, k) => w[0] * A[3 * I[0] + k] + w[1] * A[3 * I[1] + k] + w[2] * A[3 * I[2] + k];
    p.set(mix(P, 0), mix(P, 1), mix(P, 2)); n.set(mix(N, 0), mix(N, 1), mix(N, 2)).normalize();
    const shade = [mix(ao, 0), mix(ao, 1), mix(ao, 2)];
    const line = streak(p), scale = comb(p, n, flow), sk = weights(p.x, p.y, p.z), calm = 1 - _near, fuzz = rnd() < FUZZ;
    const [tl, off] = tuftSeed(p, n, flow, cc), lock = tuft(p.x, p.y, p.z) / 1.6;
    // 1画素より細い毛は、動かすと明滅する。寝た毛は太めに、1本の中の色差は小さくして抑える
    // うぶ毛は長さをばらけさせ、輪郭をふんわり消す
    const len = fuzz ? (0.006 + Math.min(0.018, -0.02 * Math.log(1 - rnd()))) * scale * lerp(0.82, 1, smooth(0.1, 0.22, p.y)) : 0.0165 * lerp(0.75, 1.2, rnd()) * (1 + 0.15 * lock) * lerp(0.88, 1.12, tl) * scale;
    if (fuzz) dir.copy(n).multiplyScalar(lerp(0.5, 1.05, rnd())).addScaledVector(flow, 0.75); else dir.copy(n).multiplyScalar(LIFT * lerp(0.5, 1.5, rnd())).addScaledVector(flow, 0.95);
    const loose = fuzz ? 0.36 : 0.16;
    dir.x += (rnd() - 0.5) * loose; dir.y += (rnd() - 0.5) * loose; dir.z += (rnd() - 0.5) * loose;
    dir.normalize();
    p.addScaledVector(n, lift * scale * lerp(0.5, 0.9, rnd()));
    r.copy(p).addScaledVector(dir, len);
    if (!fuzz) r.addScaledVector(cc, 0.8 * calm); // 毛先を束の筋へ寄せる
    side.crossVectors(dir, n).normalize().applyAxisAngle(dir, (rnd() - 0.5) * 1.8).multiplyScalar((fuzz ? 0.0008 : 0.0014) * lerp(0.7, 1.3, rnd()));
    const floor = 0.0006 + 0.0002 * (s % 8); // 床で寝た毛どうしが同じ高さに重ならないようにする
    r.y = Math.max(r.y, floor); p.y = Math.max(p.y, floor);

    const o = s * 9;
    p.clone().add(side).toArray(pos, o); p.clone().sub(side).toArray(pos, o + 3); r.toArray(pos, o + 6);
    const up = smooth(0.15, 0.8, n.y);
    // 法線は地肌寄りにして、面としてやわらかく陰影をつける
    nn.copy(n).addScaledVector(dir, fuzz ? 0.08 : 0.18).addScaledVector(cc, fuzz ? 0 : (-ROUND / TUFT) * calm * (1 - 0.7 * up)).normalize(); // 束に小さな丸みをつけ、光で束が見えるようにする
    for (let k = 0; k < 3; k++) nn.toArray(nor, o + 3 * k);
    // 束の筋は明るく、束と束のあいだは暗く。上を向いた面は光で飛ぶので濃淡を弱める
    const sole = soleness(n, p.y), depth = fuzz ? 0 : lerp(1, 0.25, up) * (1 + 0.45 * shadowed(p.y)) * (1 - 0.7 * sole);
    const v0 = lerp(0.985, 1.015, rnd()) + 0.05 * shadowed(p.y) + depth * (TONE * (0.45 - off) + 0.16 * (tl - 0.5) + 0.11 * lock);
    [0, 0, 1].forEach((t, k) => {
      c.copy(FUR_ROOT).lerp(FUR_TIP, fuzz ? 0.9 : lerp(0.8, 1, t)).multiplyScalar(v0 * line * (t ? 1 : 1 - VALLEY * depth));
      multiply(c, HEM_SHADE, rimness(p.x, p.y, p.z) ** 2);
      multiply(c, SOLE_SHADE, sole);
      // 毛先へ向けて透かす。アルファを見ない表示先では、これまでどおり不透明な毛になる
      col.set([c.r * shade[0], c.g * shade[1], c.b * shade[2], 1 - t].map((x) => Math.round(clamp(x) * 255)), s * 12 + 4 * k);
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

const DEEP = 0.15; // いちばん下の層をどれだけ暗くするか
const SHELLS = 8, SHELL_HEIGHT = 0.0095;
const pile = (name, extra) => new THREE.MeshPhysicalMaterial({ name, vertexColors: true, roughness: 1, sheen: 0.5, sheenRoughness: 0.6, sheenColor: color('#fff0da'), ...extra });
// 層が上がるほどしきい値を上げ、毛を先細りにする(模様は書き出し時に埋め込む)
const shellPile = (L) => pile(`FurShell_${L + 1}`, { alphaTest: 0.06 + 0.86 * (L / (SHELLS - 1)) ** 1.15 });

export function buildCharacter({ fur = 240000, step = 0.0078 } = {}) {
  // 脇の下では毛が押しつぶされるので、地肌を引っこめずに腕と胴を密着させる
  const f = fur ? (x, y, z) => body(x, y, z) + furDepth(y) * (1 - 0.85 * smooth(0.215, 0.27, y) * armCrease(x, y, z)) * (1 - 0.66 * hem(x, y, z)) : (x, y, z) => body(x, y, z);
  const split = (half, sink = 0) => (x, y, z) => Math.max(f(x, y, z) + sink * hem(x, y, z), armSlit(x, y, z, half));
  const fs = (x, y, z) => body(x, y, z, true) + (fur ? furDepth(y) * (1 - 0.66 * hem(x, y, z)) : 0);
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

  const base = buildBody(split(0.0068, fur ? 0.003 : 0), step, color(fur ? '#cbb39d' : '#e7d5c5'), fs, fur ? 0.004 : 0);
  skinned('Body', base.geometry, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, sheen: fur ? 0 : 0.6, sheenRoughness: 0.6, sheenColor: color('#fff0d8') }));
  if (fur) {
    const shells = Array.from({ length: SHELLS }, (_, L) => shellPile(L));
    const under = new THREE.SkinnedMesh(buildShells(split(0.007), 0.011, SHELLS, SHELL_HEIGHT, fs), shells); // 切れ目は地肌より浅くすると腕と胴のあいだに膜が張り、深くするとわきの下で地肌がのぞく
    under.name = 'Fur_Under';
    group.add(under);
    under.bind(skeleton, new THREE.Matrix4());
    skinned('Fur', buildStrands(base, fur, SHELL_HEIGHT * ROOT), pile('Fur'));
  }

  const head = bones.find((b) => b.name === 'Head');
  const origin = new THREE.Vector3(...JOINTS.Head.slice(1));
  const add = (name, geometry, material) => {
    const m = new THREE.Mesh(geometry, Object.assign(material, { name }));
    m.name = name;
    head.add(m);
    return m;
  };
  add('Face_Skin', faceSkin(origin), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, specularIntensity: 0 })); // スエード調。反射をなくし、きめは模様の画像(suedeTexture)で出す
  const features = add('Face_Features', faceFeatures(origin), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, specularIntensity: 0 })); // 目はつや消し。部屋の映り込みが足されると黒が浅くなり、光って見える
  features.updateMorphTargets();
  add('Face_Blush', faceBlush(origin), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, specularIntensity: 0, transparent: true, depthWrite: false })).updateMorphTargets();
  const names = Object.keys(EXPRESSIONS);
  return { group, clips: createClips(names.length, names.indexOf('Blink')) };
}
