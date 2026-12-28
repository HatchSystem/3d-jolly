import * as THREE from 'three';
import { FX, FY, fpx, FACE, faceZ, faceRadius, smooth, lerp } from './shape.js';
import { tone } from './tone.js';
import { NAP_MEAN } from './furtexture.js';

const srgb = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

// ---- 肌(ほほ・ふちの陰影は頂点カラー) ----------------------------------------
export function faceSkin(origin) {
  // 環は、細い線を描くふちの近くだけ細かくする
  const RINGS = [...Array.from({ length: 32 }, (_, i) => (0.93 * (i + 1)) / 32), ...Array.from({ length: 16 }, (_, i) => 0.93 + (0.125 * (i + 1)) / 16)];
  const rings = RINGS.length, seg = 160, pos = [], col = [], uv = [], idx = [];
  const skin = srgb(231.5, 213, 183), c = new THREE.Color();
  const tint = (r, g, b) => { c.r *= r; c.g *= g; c.b *= b; };
  const put = (x, y) => {
    const r = faceRadius(x, y), e = Math.min(1, r * r), v = Math.min(0.9, (y - FACE.y) / fpx(60)), s = Math.max(-1, Math.min(1, (x - FACE.x) / FACE.w)), at = (cx, w) => (x - FX(cx)) / fpx(w);
    pos.push(x - origin.x, y - origin.y, faceZ(x, y) - origin.z);
    uv.push(0.5 + (x - FACE.x) / (2.3 * FACE.w), 0.5 + (y - FACE.y) / (2.3 * FACE.w));
    c.copy(skin).multiplyScalar((1 + (0.042 + 0.07 * smooth(0.5, 1, Math.abs(y - FACE.y) / (y > FACE.y ? FACE.top : FACE.bottom))) * s) / NAP_MEAN); // 正本は右から光が当たり、右のほほが明るい
    tint(1, 1, 1 + 0.09 * Math.max(0, s) ** 1.5); // 右の外側は黄みが抜けて、やや桃色になる
    tint((1 + 0.084 * v) * (1 - 0.1 * e), (1 + 0.114 * v) * (1 - 0.13 * e), (1 + 0.11 * v) * (1 - 0.08 * e)); // 中央から上は黄みのある明るいクリーム色で、外側とあごはわずかに赤みへ寄る
    const b = [225.8, 329.8].reduce((m, cx) => Math.max(m, Math.exp(-((at(cx, 20) ** 2 + ((y - FY(164)) / fpx(21)) ** 2) ** 1.35))), 0); // ほほは中心が平らで、輪郭なく消える
    tint(1, 1 - 0.28 * b, 1 - 0.2 * b);
    const chin = smooth(0.7, 1, r) * smooth(0, 1, (FACE.y - y) / FACE.bottom);
    tint(1 - 0.12 * chin, 1 - 0.14 * chin, 1 - 0.24 * chin);
    const line = r > 1 ? 1 : Math.exp(-(((r - 1) / 0.022) ** 2)); // 肌とフードのすき間の、細い金茶の線
    const low = smooth(-0.5, 0.6, (FACE.y - y) / FACE.bottom); // 上ほど色が深く、あごでは淡い
    tint(1 - 0.2 * line, 1 - lerp(0.33, 0.23, low) * line, 1 - lerp(0.51, 0.28, low) * line);
    tint(...tone(x, y, faceZ(x, y), true));
    col.push(c.r, c.g, c.b);
  };
  put(FACE.x, FACE.y);
  for (let r = 1; r <= rings; r++) for (let s = 0; s < seg; s++) {
    const a = (s / seg) * Math.PI * 2, cx = Math.cos(a), sy = Math.sin(a);
    const k = 1 / faceRadius(FACE.x + cx * 0.1, FACE.y + sy * 0.1) * 0.1 * RINGS[r - 1];
    put(FACE.x + cx * k, FACE.y + sy * k);
  }
  for (let s = 0; s < seg; s++) {
    const n = (s + 1) % seg;
    idx.push(0, 1 + s, 1 + n);
    for (let r = 0; r < rings - 1; r++) {
      const a = 1 + r * seg + s, b = 1 + r * seg + n, d = a + seg, e = b + seg;
      idx.push(a, d, e, a, e, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // ふちの丸みは光の向きで線の濃さを変えてしまうので、法線は丸めの手前の環からもらう
  const N = g.attributes.normal.array, from = RINGS.findIndex((r) => r > 0.92);
  for (let r = from + 1; r < rings; r++) for (let q = 0; q < seg * 3; q++) N[(1 + r * seg) * 3 + q] = N[(1 + from * seg) * 3 + q];
  return g;
}

// ---- 目・口・まゆなど ----------------------------------------------------------
// すべて「中心線＋太さ」の同じ格子で作るので、点目⇔への字目⇔口の開閉を連続変形できる。
// x,y,a,b,c,d は正本画像のpx単位。c は中心線の曲がり(+で両端が上がる)、p は端の丸まり。
const EL = 228.8, ER = 324.2, EY = 143.5, MX = 277.5, EYE_D = 3.4;
const eye = (x, o = {}) => ({ x, y: EY, a: 9.9, b: 10.4, c: 0, p: 2, d: EYE_D, lift: 0, tilt: 0, ...o });
const arc = (x, c, o = {}) => eye(x, { a: 10.5, b: 1.5, c, p: 7, d: 1.6, y: EY - c * 0.5, ...o });
const none = (o) => ({ a: 0.01, b: 0.01, c: 0, p: 2, d: 0.01, lift: -6, tilt: 0, ...o });
// 目のつや。正本は右上に、ふちに沿って傾いた楕円がひとつ。左右で少し違う
const shine = (x, dx = 0, dy = 0) => ({ ...(x < MX ? { x: x + 5.3 + dx, a: 4.3, b: 2.3, tilt: -0.92 } : { x: x + 4.3 + dx, a: 4.7, b: 2.7, tilt: -0.79 }), y: EY - 4.5 + dy, c: 0, p: 2, d: 0.35, lift: 0.1, on: [x + dx, EY + dy] });
const mouth = (o = {}) => ({ x: MX, y: 168.5, a: 14, b: 1.5, c: 6.7, p: 5, d: 1.4, lift: 0, tilt: 0, ...o });
const brow = (x, o = {}) => ({ x, y: 122, a: 7.5, b: 1.3, c: -2, p: 5, d: 1.2, lift: 0, tilt: 0, ...o });

const BASE = {
  eyeR: eye(EL), eyeL: eye(ER),
  shineR: shine(EL), shineL: shine(ER),
  mouth: mouth(), tongue: none({ x: MX, y: 170 }),
  browR: none({ x: EL, y: 122 }), browL: none({ x: ER, y: 122 }),
  tearR: none({ x: EL - 4, y: 158 }), tearL: none({ x: ER + 4, y: 158 }),
  sweat: none({ x: 352, y: 112 }),
};
const noShine = { shineR: none({ x: EL, y: EY }), shineL: none({ x: ER, y: EY }) };
const both = (f) => ({ eyeR: f(EL, 1), eyeL: f(ER, -1) });
const moved = (dx, dy) => ({ ...both((x) => eye(x + dx, { y: EY + dy })), shineR: shine(EL, dx, dy), shineL: shine(ER, dx, dy) });

export const EXPRESSIONS = {
  Happy: { ...both((x) => arc(x, -7)), ...noShine, mouth: mouth({ y: 169, a: 10.5, b: 4.6, c: 3, p: 2.2, d: 1.6 }), tongue: { ...BASE.tongue, x: MX, y: 171, a: 5.5, b: 2, d: 1, lift: 1.2 } },
  Joy: { ...both((x) => arc(x, -8, { a: 11.5 })), ...noShine, mouth: mouth({ y: 172, a: 14.5, b: 8.6, c: 4.5, p: 2.3, d: 1.8 }), tongue: { ...BASE.tongue, x: MX, y: 176, a: 8.5, b: 3.6, d: 1.2, lift: 1.3 } },
  Surprised: { ...both((x) => eye(x, { a: 10.4, b: 11.4 })), mouth: mouth({ y: 172, a: 6, b: 7.6, c: 0, p: 2, d: 1.8 }), tongue: { ...BASE.tongue, x: MX, y: 175, a: 3.4, b: 2.6, d: 1, lift: 1.3 }, browR: brow(EL, { y: 118 }), browL: brow(ER, { y: 118 }) },
  Thinking: { ...moved(3, -4), mouth: mouth({ y: 168, a: 7.5, c: -3.5 }), browR: brow(EL, { y: 121, tilt: 0.12 }), browL: brow(ER, { y: 117, tilt: 0.1 }) },
  Troubled: { mouth: mouth({ y: 169, a: 8.5, c: -4 }), browR: brow(EL, { y: 124, c: -1, tilt: 0.38 }), browL: brow(ER, { y: 124, c: -1, tilt: -0.38 }), sweat: { x: 352, y: 118, a: 4.6, b: 6.6, c: 0, p: 2, d: 3, lift: 1.5, tilt: 0 } },
  Cry: { ...both((x) => eye(x, { b: 9 })), mouth: mouth({ y: 171, a: 9, c: -5 }), browR: brow(EL, { y: 124, c: -1, tilt: 0.42 }), browL: brow(ER, { y: 124, c: -1, tilt: -0.42 }), tearR: { x: EL - 5, y: 163, a: 4.6, b: 7.6, c: 0, p: 2, d: 3, lift: 1.5, tilt: 0 }, tearL: { x: ER + 5, y: 163, a: 4.6, b: 7.6, c: 0, p: 2, d: 3, lift: 1.5, tilt: 0 } },
  Determined: { mouth: mouth({ y: 167, a: 9, c: 2.4 }), browR: brow(EL, { y: 126, a: 9, b: 1.7, c: 0, tilt: -0.36 }), browL: brow(ER, { y: 126, a: 9, b: 1.7, c: 0, tilt: 0.36 }) },
  Sleepy: { ...both((x) => arc(x, 4.5)), ...noShine, mouth: mouth({ y: 171, a: 5.5, b: 5.8, c: 0, p: 2, d: 1.6 }), tongue: { ...BASE.tongue, x: MX, y: 173, a: 3, b: 2, d: 1, lift: 1.2 } },
  Wink: { eyeL: arc(ER, -6), shineL: noShine.shineL },
  Blink: { ...both((x) => arc(x, 3)), ...noShine },
};

const COLORS = {
  eye: srgb(13, 13, 14), shine: srgb(190, 188, 184), mouth: srgb(40, 23, 12), tongue: srgb(226, 120, 104),
  brow: srgb(96, 66, 46), tear: srgb(128, 200, 240), sweat: srgb(128, 200, 240),
};
const NU = 22, NV = 14;

function blob(s, origin, out) {
  const ct = Math.cos(s.tilt), st = Math.sin(s.tilt);
  const point = (t, v) => {
    const e = Math.max(0, 1 - Math.abs(t) ** s.p) ** (1 / s.p);
    const slope = (2 * s.c * t) / s.a, l = Math.hypot(1, slope), h = s.b * e * Math.cos(v);
    const lx = s.a * t - (slope / l) * h, ly = s.c * t * t + h / l;
    const px = lx * ct - ly * st, py = lx * st + ly * ct, x = FX(s.x + px), y = FY(s.y) + fpx(py);
    const on = s.on ? EYE_D * Math.sqrt(Math.max(0, 1 - ((s.x + px - s.on[0]) / 9.9) ** 2 - ((s.y - py - s.on[1]) / 10.4) ** 2)) : 0; // つやは目の丸みに沿わせる
    out.push(x - origin.x, y - origin.y, faceZ(x, y) + fpx(on + s.lift + s.d * e * Math.sin(v)) - origin.z);
  };
  point(-1, 0);
  for (let i = 1; i < NU; i++) for (let j = 0; j < NV; j++) point(-Math.cos((i / NU) * Math.PI), (j / NV) * Math.PI * 2);
  point(1, 0);
}

export function faceFeatures(origin) {
  const names = Object.keys(BASE), per = 2 + (NU - 1) * NV;
  const build = (over) => { const o = []; for (const n of names) blob(over[n] || BASE[n], origin, o); return new Float32Array(o); };
  const idx = [], col = [];
  names.forEach((n, k) => {
    const o = k * per, end = o + per - 1, at = (i, j) => o + 1 + (i - 1) * NV + (j % NV);
    for (let j = 0; j < NV; j++) {
      idx.push(o, at(1, j + 1), at(1, j), end, at(NU - 1, j), at(NU - 1, j + 1));
      for (let i = 1; i < NU - 1; i++) idx.push(at(i, j), at(i + 1, j + 1), at(i + 1, j), at(i, j), at(i, j + 1), at(i + 1, j + 1));
    }
    const c = COLORS[n.replace(/[LR]$/, '')], q = new THREE.Color();
    for (let i = 0; i < per; i++) {
      const height = Math.sin((Math.ceil(i / NV) / NU) * Math.PI) * Math.sin((((i - 1) % NV) / NV) * Math.PI * 2);
      q.copy(c);
      if (n.startsWith('shine')) q.lerpColors(COLORS.eye, c, Math.max(0, height) ** 3); // つやの縁は目の黒へぼかす
      col.push(q.r, q.g, q.b);
    }
  });
  const normals = (p) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g.attributes.normal.array;
  };
  const base = build({}), bn = normals(base);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(bn, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.morphTargetsRelative = true;
  g.morphAttributes.position = []; g.morphAttributes.normal = [];
  for (const [name, over] of Object.entries(EXPRESSIONS)) {
    const p = build(over), n = normals(p);
    g.morphAttributes.position.push(Object.assign(new THREE.BufferAttribute(p.map((v, i) => v - base[i]), 3), { name }));
    g.morphAttributes.normal.push(Object.assign(new THREE.BufferAttribute(n.map((v, i) => v - bn[i]), 3), { name }));
  }
  return g;
}
