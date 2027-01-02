import * as THREE from 'three';
import { FX, FY, fpx, FACE, faceZ, faceRadius, smooth, lerp } from './shape.js';
import { tone } from './tone.js';
import { NAP_MEAN } from './furtexture.js';

const srgb = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

const FLAT = 0.75;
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
  // 横へ回り込む分の陰は、正本の正面にはないので弱める
  const N = g.attributes.normal.array;
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i] * FLAT, N[i + 1], N[i + 2]); N[i] *= FLAT / l; N[i + 1] /= l; N[i + 2] /= l; }
  // ふちの丸みは光の向きで線の濃さを変えてしまうので、法線は丸めの手前の環からもらう
  const from = RINGS.findIndex((r) => r > 0.92);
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
  mouth: mouth(), tongue: none({ x: MX, y: 170 }), teethUp: none({ x: MX, y: 170 }), teethLow: none({ x: MX, y: 176 }),
  browR: none({ x: EL, y: 140 }), browL: none({ x: ER, y: 140 }),
  tearR: none({ x: EL - 4, y: 158 }), tearL: none({ x: ER + 4, y: 158 }),
};
const noShine = { shineR: none({ x: EL, y: EY }), shineL: none({ x: ER, y: EY }) };
const both = (f) => ({ eyeR: f(EL, 1), eyeL: f(ER, -1) });
// まぶたが半分おりた目。平らに切った目の上に、まぶたの線を1本のせる。slant は外側が上がる向きの傾き
const lidded = (y, slant, o = {}) => ({
  ...both((x, m) => eye(x, { y, a: 9.2, b: 9.6, cut: [1.5, -m * slant], ...o })), ...noShine,
  browR: brow(EL - 0.5, { y: y - 1.5, a: 13.5, tilt: -slant }), browL: brow(ER + 0.5, { y: y - 1.5, a: 13.5, tilt: slant }),
});

/** 設定シートの表情。ここにない「泣く・眠い・ウインク」は、同じ描き方でそろえた追加分 */
export const EXPRESSIONS = {
  Smile: { ...both((x) => arc(x, -6.5, { a: 11, y: EY - 1 })), ...noShine, mouth: mouth({ y: 172, a: 31, c: 15 }) },
  BigGrin: { ...both((x) => arc(x, -6.5, { a: 11, y: EY - 3 })), ...noShine, mouth: mouth({ y: 175, a: 33, b: 17, c: 7, p: 2.7, d: 1.6 }), teethUp: { ...BASE.teethUp, y: 163.5, a: 23, b: 3.6, c: 4, p: 4, d: 1, lift: 1.3 }, teethLow: { ...BASE.teethLow, y: 188, a: 11, b: 2.2, c: 1, p: 3, d: 0.8, lift: 1.2 } },
  Serious: { ...lidded(148, 0.1), mouth: mouth({ y: 169, a: 16, c: 0, b: 1.3 }) },
  Surprised: { ...both((x) => eye(x, { a: 9.6, b: 12 })), mouth: mouth({ y: 181, a: 11, b: 17, c: 0, p: 2, d: 1.8 }) },
  Shy: { ...both((x) => eye(x, { y: 146, a: 9, b: 9, under: [-3, 3.5] })), shineR: shine(EL, 0, 2), shineL: shine(ER, 0, 2), mouth: mouth({ y: 173, a: 25, c: 11 }) },
  Thinking: { ...both((x) => eye(x, { y: 144, a: 9.2, b: 9.4, under: [-4.5, 3] })), mouth: mouth({ y: 172, a: 22, c: 8, tilt: 0.2 }) },
  SlightlySad: { ...both((x) => eye(x, { a: 9.2, b: 9.6 })), mouth: mouth({ y: 164, a: 13, c: -6 }) },
  Sad: { ...lidded(148, -0.3), mouth: mouth({ y: 164, a: 18, c: -9.5 }) },
  Cry: { ...lidded(147, -0.3), mouth: mouth({ y: 166, a: 16, c: -8.5 }), tearR: { x: EL - 5, y: 165, a: 4.6, b: 7.6, c: 0, p: 2, d: 3, lift: 1.5, tilt: 0 }, tearL: { x: ER + 5, y: 165, a: 4.6, b: 7.6, c: 0, p: 2, d: 3, lift: 1.5, tilt: 0 } },
  Sleepy: { ...both((x) => arc(x, 4.5)), ...noShine, mouth: mouth({ y: 171, a: 5.5, b: 5.8, c: 0, p: 2, d: 1.6 }), tongue: { ...BASE.tongue, x: MX, y: 173, a: 3, b: 2, d: 1, lift: 1.2 } },
  Wink: { eyeL: arc(ER, -6), shineL: noShine.shineL },
  Blink: { ...both((x) => arc(x, 3)), ...noShine },
};

// ほほの赤みが増す表情と、薄い赤を重ねる枚数(設定シートの赤みを実測)
const BLUSH = { Smile: 2, BigGrin: 1, Serious: 3, Surprised: 1, Shy: 5, Sad: 1, Cry: 2 }, BLUSH_R = 33;
/** ほほの赤み。頂点カラーは表情で変えられないソフトが多いので、薄い赤の円を重ね、表情の変形で1点から広げる */
export function faceBlush(origin) {
  const rings = 8, seg = 28, layers = Math.max(...Object.values(BLUSH)), base = [], open = [], nor = [], col = [], idx = [], c = srgb(236, 92, 84), e = 0.002;
  const at = (x, y, up) => [x - origin.x, y - origin.y, faceZ(x, y) + up - origin.z];
  for (let L = 0; L < layers; L++) for (const cx of [225.8, 329.8]) {
    const o = base.length / 3, mx = FX(cx), my = FY(167), up = 0.0012 + 0.0002 * L;
    for (let r = 0; r <= rings; r++) for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2, k = r / rings, x = mx + fpx(BLUSH_R) * k * Math.cos(a), y = my + fpx(BLUSH_R) * k * Math.sin(a);
      base.push(...at(mx, my, up)); open.push(...at(x, y, up));
      nor.push(...new THREE.Vector3(faceZ(x - e, y) - faceZ(x + e, y), faceZ(x, y - e) - faceZ(x, y + e), 2 * e).normalize());
      col.push(c.r, c.g, c.b, 0.105 * (1 - k * k) ** 2);
      if (r < rings) { const n = (s + 1) % seg, p = o + r * seg; idx.push(p + s, p + seg + s, p + seg + n, p + s, p + seg + n, p + n); }
    }
  }
  const g = new THREE.BufferGeometry(), per = base.length / layers;
  for (const [n, v, size] of [['position', base, 3], ['normal', nor, 3], ['color', col, 4]]) g.setAttribute(n, new THREE.Float32BufferAttribute(v, size));
  g.setIndex(idx);
  g.morphTargetsRelative = true;
  g.morphAttributes.position = Object.keys(EXPRESSIONS).map((name) => Object.assign(new THREE.Float32BufferAttribute(base.map((b, i) => (i < per * (BLUSH[name] ?? 0) ? open[i] - b : 0)), 3), { name }));
  return g;
}

const COLORS = {
  eye: srgb(11, 11, 11), eyeLit: srgb(50, 49, 48), shine: srgb(190, 188, 184), mouth: srgb(24, 15, 11), teeth: srgb(240, 236, 228), tongue: srgb(226, 120, 104),
  brow: srgb(18, 14, 12), tear: srgb(128, 200, 240),
};
const NU = 22, NV = 14;
// つや消しの黒。光のほうを向く右上ほど、ふちなくわずかに明るい。u,v は目の中心からの位置(ふちで長さ1)
const matte = (q, u, v) => q.lerpColors(COLORS.eye, COLORS.eyeLit, smooth(-0.9, 0.75, 0.6 * u + 0.8 * v) * (1 - smooth(0.55, 1, Math.hypot(u, v))));

function blob(s, origin, out) {
  const ct = Math.cos(s.tilt), st = Math.sin(s.tilt);
  const point = (t, v) => {
    const e = Math.max(0, 1 - Math.abs(t) ** s.p) ** (1 / s.p);
    const slope = (2 * s.c * t) / s.a, l = Math.hypot(1, slope), h = s.b * e * Math.cos(v);
    const lx = s.a * t - (slope / l) * h;
    let ly = s.c * t * t + h / l;
    if (s.cut) ly = Math.min(ly, s.cut[0] + s.cut[1] * lx); // まぶたで上を切る [高さ, 傾き]
    if (s.under) ly = Math.max(ly, s.under[0] - s.under[1] * (lx / s.a) ** 2); // 持ち上がったほほで下を切る [高さ, 丸み]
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
  const base = build({}), idx = [], col = [];
  names.forEach((n, k) => {
    const o = k * per, end = o + per - 1, at = (i, j) => o + 1 + (i - 1) * NV + (j % NV);
    for (let j = 0; j < NV; j++) {
      idx.push(o, at(1, j + 1), at(1, j), end, at(NU - 1, j), at(NU - 1, j + 1));
      for (let i = 1; i < NU - 1; i++) idx.push(at(i, j), at(i + 1, j + 1), at(i + 1, j), at(i, j), at(i, j + 1), at(i + 1, j + 1));
    }
    const c = COLORS[n.replace(/([LR]|Up|Low)$/, '')], q = new THREE.Color();
    for (let i = 0; i < per; i++) {
      const height = Math.sin((Math.ceil(i / NV) / NU) * Math.PI) * Math.sin((((i - 1) % NV) / NV) * Math.PI * 2);
      q.copy(c);
      const eyeX = n.endsWith('R') ? EL : ER, u = (base[(o + i) * 3] + origin.x - FX(eyeX)) / fpx(9.9), v = (base[(o + i) * 3 + 1] + origin.y - FY(EY)) / fpx(10.4);
      if (n.startsWith('eye')) matte(q, u, v);
      if (n.startsWith('shine')) matte(q, u, v).lerp(c, Math.max(0, height) ** 3); // つやの縁は目の黒へぼかす
      col.push(q.r, q.g, q.b);
    }
  });
  const normals = (p) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g.attributes.normal.array;
  };
  const bn = normals(base);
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
