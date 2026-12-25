// キャラクターの形状定義。
// 正本画像(554x554px)の実測値をそのまま使い、身長=1.0 に正規化した符号付き距離関数(SDF)で表す。
// 座標系: +Y 上 / +Z 正面 / +X 画像の右側(キャラクターの左手側)

const PX = 1 / 489;
export const px = (v) => v * PX;
export const X = (x) => (x - 278) * PX;
export const Y = (y) => (522 - y) * PX;

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * h * k / 6;
};
const smax = (a, b, k) => -smin(-a, -b, k);

// ---- 断面プロファイル [半幅px, 画像y] を滑らかな折れ線にする -------------------
function spline(points, sub = 6) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    for (let j = 0; j < sub; j++) {
      const t = j / sub, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(points[points.length - 1]);
  return out.map(([w, y]) => [Math.max(0, px(w)), Y(y)]);
}

// 回転体プロファイル(rho>=0 側)への符号付き距離
function profileDistance(poly, r, y) {
  let best = 1e9, inside = false;
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[i + 1];
    const ex = bx - ax, ey = by - ay, wx = r - ax, wy = y - ay;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-12));
    const dx = wx - ex * t, dy = wy - ey * t, d = dx * dx + dy * dy;
    if (d < best) best = d;
    if ((ay > y) !== (by > y) && r < ax + ((y - ay) * ex) / ey) inside = !inside;
  }
  return inside ? -Math.sqrt(best) : Math.sqrt(best);
}

const TORSO = spline([
  [0, 34], [24, 35], [48, 39], [66, 47], [83, 56], [100, 75], [112, 95], [119, 116], [123, 136], [126, 160],
  [128, 185], [129, 210], [129, 235], [127, 262], [125, 290], [128, 320], [133, 350], [138, 380], [139, 402],
  [135, 424], [126, 442], [108, 456], [80, 464], [44, 468], [0, 469],
]);
const LEG = spline([[0, 425], [52, 428], [57, 445], [56, 463], [49, 482], [46, 500], [45, 512], [40, 519], [28, 522], [0, 522]]);

const torsoDepth = (y) => lerp(1.0, 0.95, smooth(0.45, 0.7, y));
// 三面図の横向きに合わせ、腰から下は頭より少し後ろに重心がある
const torsoZ = (y) => -0.024 * (1 - smooth(0.3, 0.62, y));

function torso(x, y, z) {
  const k = torsoDepth(y);
  return profileDistance(TORSO, Math.hypot(x, (z - torsoZ(y)) / k), y);
}

const LEG_X = px(62);
function leg(x, y, z) {
  const toe = 0.012 * (1 - smooth(0.0, 0.08, y));
  return profileDistance(LEG, Math.hypot(x - LEG_X, (z - toe) / 1.38), y);
}

// 先細りカプセル。zs は奥行き方向の扁平率
function cone(x, y, z, a, b, zs) {
  const pz = (z - (a[3] || 0)) / zs;
  const ex = b[0] - a[0], ey = b[1] - a[1], wx = x - a[0], wy = y - a[1];
  const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
  return Math.hypot(wx - ex * t, wy - ey * t, pz) - lerp(a[2], b[2], t);
}
// 中心線と太さを滑らかに補間して、関節で膨らまない一本の腕にする
function tube(points, sub = 9) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    for (let j = 0; j < sub; j++) {
      const t = j / sub, t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  return [...out, points[points.length - 1]];
}
const A = (ox, y, r, z = 0) => [px(ox), Y(y), px(r), z];
const ARM = tube([A(120, 258, 24), A(146, 305, 29), A(163, 350, 32), A(173, 390, 31), A(176, 417, 25)]);
const THUMB = [A(159, 384, 14, 0.026), A(157, 411, 12.5, 0.026)];

const ARM_DEPTH = 1.16; // 腕の断面はほぼ円。前後にわずかに広いだけ
function arm(x, y, z) {
  let d = 1e9;
  for (let i = 0; i < ARM.length - 1; i++) d = Math.min(d, cone(x, y, z, ARM[i], ARM[i + 1], ARM_DEPTH));
  return smin(d, cone(x, y, z, THUMB[0], THUMB[1], ARM_DEPTH), 0.008);
}
export function armCenterX(y) {
  for (let i = 0; i < ARM.length - 1; i++) {
    const a = ARM[i], b = ARM[i + 1];
    if (y >= b[1]) return lerp(a[0], b[0], clamp((a[1] - y) / (a[1] - b[1])));
  }
  return ARM[ARM.length - 1][0];
}

// ---- 顔の開口部(上はなだらかなドーム、下は角の丸い四角に近い) -----------------------------------------
export const FACE = { y: Y(146), w: px(92.5), top: px(70), bottom: px(63), nTop: 2.35, nBottom: 3.2 };
export function faceRadius(x, y) {
  const dy = y - FACE.y;
  const h = dy > 0 ? FACE.top : FACE.bottom, n = dy > 0 ? FACE.nTop : FACE.nBottom;
  return (Math.abs(x / FACE.w) ** n + Math.abs(dy / h) ** n) ** (1 / n);
}
export const openingDistance = (x, y) => (faceRadius(x, y) - 1) * 0.15;

/** 顔パーツを載せる肌の表面 z */
export function faceZ(x, y) {
  const r = faceRadius(x, y);
  const level = -0.014 + 0.023 * (1 - r * r);
  let a = 0, b = 0.45;
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (torso(x, y, m) < level) a = m; else b = m;
  }
  return (a + b) / 2;
}

// ---- 全身 ----------------------------------------------------------------------
/** 各部位までの距離。スキニングとUV分割にも使う */
export function parts(x, y, z) {
  const ax = Math.abs(x);
  return { torso: torso(x, y, z), arm: arm(ax, y, z), leg: leg(ax, y, z) };
}
// 肩では胴と一体、脇より下では腕が離れる
export const armFree = (y) => 1 - smooth(Y(335), Y(280), y);

export function body(x, y, z) {
  const p = parts(x, y, z);
  let d = p.torso;
  if (z > 0 && y > 0.5) {
    const s = openingDistance(x, y) + 0.011, front = smooth(0, 0.08, z); // 丸めで広がる分だけ開口を狭めておく
    d -= 0.009 * Math.exp(-(((s - 0.022) / 0.024) ** 2)) * front; // ふちのふくらみ
    d = smax(d, -Math.max(s, -(p.torso + 0.026), -z), 0.024);
  }
  d = smin(d, p.leg, 0.036);
  const f = armFree(y);
  // 肩は胴となじませ、脇から下は丸い腕が丸い胴に寄り添うだけにする(胴は削らない)。
  // 2つの丸みが交わる線が、そのまま腕と体のあいだのくぼみになる
  return smin(d, p.arm, lerp(0.06, 0.007, f));
}

export function normal(f, x, y, z, e = 0.0015) {
  const nx = f(x + e, y, z) - f(x - e, y, z), ny = f(x, y + e, z) - f(x, y - e, z), nz = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}
