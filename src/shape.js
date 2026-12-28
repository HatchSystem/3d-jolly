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
  // 書き出しの時間の大半がこの折れ線との距離計算なので、1本の配列に平らに並べておく [始点r, 始点y, 終点y, 向きr, 向きy, 長さの2乗]
  const line = out.map(([w, y]) => [Math.max(0, px(w)), Y(y)]), flat = new Float64Array((line.length - 1) * 6);
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1], ex = bx - ax, ey = by - ay;
    flat.set([ax, ay, by, ex, ey, ex * ex + ey * ey + 1e-12], i * 6);
  }
  return flat;
}

// 回転体プロファイル(rho>=0 側)への符号付き距離
function profileDistance(poly, r, y) {
  let best = 1e9, inside = false;
  for (let i = 0; i < poly.length; i += 6) {
    const ax = poly[i], ay = poly[i + 1], ex = poly[i + 3], ey = poly[i + 4], wx = r - ax, wy = y - ay;
    let t = (wx * ex + wy * ey) / poly[i + 5];
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const dx = wx - ex * t, dy = wy - ey * t, d = dx * dx + dy * dy;
    if (d < best) best = d;
    if (ay > y !== poly[i + 2] > y && r < ax + ((y - ay) * ex) / ey) inside = !inside;
  }
  return inside ? -Math.sqrt(best) : Math.sqrt(best);
}

const TORSO = spline([
  // 頭頂は下の crown が形を決めるので、最初の4点は実測より少し高めにしてある
  [0, 27], [30, 28], [56, 35], [73, 45], [86, 56], [100, 75], [112, 95], [119, 116], [123, 136], [128, 160],
  [131, 185], [132, 210], [131, 235], [128, 262], [125, 290], [128, 320], [133, 350], [138, 380], [140, 404],
  [138, 428], [129, 448], [111, 463], [82, 472], [44, 476], [0, 477],
]);
const LEG = spline([[0, 430], [53, 433], [57, 450], [56, 468], [49.5, 486], [47.5, 502], [46.5, 513], [42, 519], [29, 522], [0, 522]]);

const torsoDepth = (y) => lerp(1.0, 0.95, smooth(0.45, 0.7, y));
// 三面図の横向きに合わせ、腰から下は頭より少し後ろに重心がある
const torsoZ = (y) => -0.024 * (1 - smooth(0.3, 0.62, y));

// 三面図の横向きを実測した、前後の厚みの補正 [高さ, 前, 後ろ]。
// お腹は依頼者の希望で、三面図より1割ほど前へ膨らませている
const DEPTH = [
  [0.08, -0.03, -0.03], [0.15, 0, -0.038], [0.22, 0.055, -0.012], [0.3, 0.108, 0.005], [0.38, 0.134, 0.017], [0.45, 0.126, 0.02], [0.52, 0.09, 0.003],
  [0.6, 0.026, -0.007], [0.66, -0.004, -0.005], [0.75, 0, -0.003], [1, 0, -0.003],
];
// 段がつかないよう、表の値は曲線(Catmull-Rom)でつなぐ
function depthFix(y, side) {
  const n = DEPTH.length - 1;
  if (y <= DEPTH[0][0]) return DEPTH[0][side];
  if (y >= DEPTH[n][0]) return DEPTH[n][side];
  let i = 1;
  while (y > DEPTH[i][0]) i++;
  const p = (k) => DEPTH[clamp(k, 0, n)], at = (k) => p(k)[side];
  const h = p(i)[0] - p(i - 1)[0], t = (y - p(i - 1)[0]) / h;
  const slope = (k) => (k <= 0 || k >= n ? 0 : (at(k + 1) - at(k - 1)) / (p(k + 1)[0] - p(k - 1)[0]));
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * at(i - 1) + (t3 - 2 * t2 + t) * h * slope(i - 1) + (-2 * t3 + 3 * t2) * at(i) + (t3 - t2) * h * slope(i);
}
// 頭頂のドーム。正面(正本)と横(三面図)の輪郭を実測して合わせた、ひとつの丸い立体。
// 回転体の断面を高さごとに伸び縮みさせて合わせると、てっぺんに土手とへこみができるので使わない
const CROWN = { y: 0.7, top: 0.298, x: 0.27, z: 0.263 };
// 水平の断面の角ばり(2=楕円)。顔の側は、三面図の横と斜めの正本で目や切り抜きが後ろへ回り込んで見えるので丸くする。横は正面の輪郭になるので角ばらせておく
const headSection = (y, z) => lerp(lerp(2.15, lerp(2.9, 2.3, smooth(0.05, 0.15, z)), smooth(0.5, 0.68, y)), 2.25, smooth(0.8, 0.98, y));
function crown(x, y, zc) {
  const dy = Math.max(0, y - CROWN.y) / CROWN.top, ax = Math.abs(x / CROWN.x), az = Math.abs(zc / CROWN.z), n = headSection(y, zc);
  // 水平の断面は頭と同じ形にして、ドームの裾で段がつかないようにする
  const rho = (ax ** n + az ** n) ** (1 / n);
  // 縦の丸みは、左右(正本の正面)より前後(三面図の横)のほうが丸い
  const p = lerp(2.45, 2, (az * az) / (ax * ax + az * az + 1e-9));
  return ((rho ** p + dy ** p) ** (1 / p) - 1) * 0.26 - 0.06 * smooth(CROWN.y + 0.12, CROWN.y, y) - 2 * smooth(CROWN.y, CROWN.y - 0.2, y); // 首に段がつかないよう、裾でゆっくり効きを抜く
}
function torso(x, y, z) {
  const zc = z - torsoZ(y);
  // 前と後ろで厚みを変える。境目(真横)は目立たないよう、なだらかにつなぐ
  const fix = lerp(depthFix(y, 2), depthFix(y, 1), smooth(-0.05, 0.05, zc));
  // 上から見た断面。体は円に近く、頭は横と後ろが角の丸い四角に近い
  // てっぺんに向かっては円に戻す
  const n = headSection(y, zc), zz = zc / (torsoDepth(y) * (1 + fix / 0.26));
  const d = profileDistance(TORSO, (Math.abs(x) ** n + Math.abs(zz) ** n) ** (1 / n), y);
  return smax(d, crown(x, y, zc), 0.02);
}

const LEG_X = px(63);
function leg(x, y, z) {
  // つま先は前へ丸くふくらませ、足裏のふちは前後で少し浮かせて丸める(歩く正本)。横幅は正面の輪郭になるので変えない
  const toe = 0.005 * (1 - smooth(0.0, 0.08, y)), front = smooth(0, 0.06, z - toe);
  const long = 1.4 + 0.32 * front * Math.exp(-(((y - 0.05) / 0.034) ** 2));
  const lift = (0.002 * smooth(0.05, 0.16, z) + 0.005 * smooth(0.06, 0.13, -z)) * (1 - smooth(0.0, 0.06, y));
  return profileDistance(LEG, Math.hypot(x - LEG_X, (z - toe) / long), y - lift);
}

// 先細りカプセル。zs は奥行き方向の扁平率
function cone(x, y, z, a, b, zs) {
  const pz = (z - a[3]) / zs;
  const ex = b[0] - a[0], ey = b[1] - a[1], wx = x - a[0], wy = y - a[1];
  let t = (wx * ex + wy * ey) / (ex * ex + ey * ey);
  if (t < 0) t = 0; else if (t > 1) t = 1;
  const dx = wx - ex * t, dy = wy - ey * t;
  return Math.sqrt(dx * dx + dy * dy + pz * pz) - (a[2] + (b[2] - a[2]) * t);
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
const AZ = 0.01; // 腕は体の中心より少し前に下がる
const ARM = tube([A(108, 234, 20, AZ), A(122.5, 258, 25.5, AZ), A(146, 305, 32, AZ), A(163, 350, 36.5, AZ), A(170, 390, 37, AZ), A(176.5, 411, 31, AZ), A(177, 426, 24.5, AZ)]);
// 親指は手の内側の前寄りにつき、先が指の上にかぶさる。その下の線(CREASE)が手のくびれになる
const THUMB = [A(159, 390, 15, 0.042), A(163, 411, 13, 0.045)];
const CREASE = [[153, 425.5], [163, 424.5], [170, 421.5], [175, 416]].map(([ox, y]) => [px(ox), Y(y)]);
/** 親指の下のくびれへの近さ(0..1)。ここは溝を掘り、毛を短く暗くする */
export function thumbCrease(x, y, z) {
  const ax = Math.abs(x);
  if (y > 0.26 || y < 0.15 || ax < 0.28 || z < -0.02) return 0;
  let d = 1;
  for (let i = 0; i < CREASE.length - 1; i++) {
    const [a, b] = [CREASE[i], CREASE[i + 1]], ex = b[0] - a[0], ey = b[1] - a[1];
    const t = clamp(((ax - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey));
    d = Math.min(d, Math.hypot(ax - a[0] - ex * t, y - a[1] - ey * t));
  }
  return Math.exp(-((d / px(4)) ** 2)) * smooth(-0.02, 0.02, z);
}

const ARM_DEPTH = 1.4; // 三面図の横向きでは、腕は幅より前後に厚い
function arm(x, y, z) {
  let d = 1e9;
  for (let i = 0; i < ARM.length - 1; i++) d = Math.min(d, cone(x, y, z, ARM[i], ARM[i + 1], ARM_DEPTH));
  return smin(d, cone(x, y, z, THUMB[0], THUMB[1], ARM_DEPTH), 0.006) + 0.012 * thumbCrease(x, y, z);
}
export function armCenterX(y) {
  for (let i = 0; i < ARM.length - 1; i++) {
    const a = ARM[i], b = ARM[i + 1];
    if (y >= b[1]) return lerp(a[0], b[0], clamp((a[1] - y) / (a[1] - b[1])));
  }
  return ARM[ARM.length - 1][0];
}

// ---- 顔の開口部(上はなだらかなドーム、下は角の丸い四角に近い) -----------------------------------------
// 正本は遠近のついた写真なので、手前にある顔は実際より大きく、画面の中心から離れて写っている。
// 正本と同じ構図で見たときに重なるよう、顔まわりの実測値はその分だけ縮めて置く
export const FRONT = 0.94;
export const FACE_SHIFT = 1.4; // 正本の目・口は、体の中心より 1.4px 右に寄っている(切り抜きは中心にある)
export const FX = (x) => X(x + FACE_SHIFT) * FRONT;
export const FY = (y) => 0.494 + (Y(y) - 0.494) * FRONT - px(3); // 正本のカメラは体の中心の高さにある
export const fpx = (v) => px(v) * FRONT;
// 正本で肌とフードの境目に見える、細い暗い線の中心。上下とも角の丸い四角で、いちばん広いのは中央より少し下
export const FACE = { x: 0, y: FY(153), w: fpx(94.2), top: fpx(80.4), bottom: fpx(58.5), nTop: 2.4, nBottom: 2.9 };
export function faceRadius(x, y) {
  const dy = y - FACE.y;
  const h = dy > 0 ? FACE.top : FACE.bottom, n = dy > 0 ? FACE.nTop : FACE.nBottom;
  return (Math.abs((x - FACE.x) / FACE.w) ** n + Math.abs(dy / h) ** n) ** (1 / n);
}
export const openingDistance = (x, y) => (faceRadius(x, y) - 1) * 0.15;
/** フードのふち(0..1)。ここだけ地肌を引っこめず毛を短くして、肌との境目を毛先ではなく地肌の壁で決める */
export const hem = (x, y, z) => (z > 0 && y > 0.5 ? 1 - smooth(1.02, 1.16, faceRadius(x, y)) : 0);

/** 顔パーツを載せる肌の表面 z */
export function faceZ(x, y) {
  const r = faceRadius(x, y);
  const level = -0.01 + 0.019 * (1 - r * r) - 0.012 * smooth(0.955, 1.04, r); // ふちは丸く奥へ落とす。毛と浅い角度で交わると、境目がギザギザになる
  let a = 0, b = 0.45;
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (torso(x, y, m) < level) a = m; else b = m;
  }
  return (a + b) / 2;
}

// ---- 全身 ----------------------------------------------------------------------
let _px = NaN, _py = NaN, _pz = NaN, _parts = null;
/** 各部位までの距離。スキニングとUV分割にも使う。同じ点を続けて聞かれることが多いので、直前の答えを覚えておく */
export function parts(x, y, z) {
  if (x === _px && y === _py && z === _pz) return _parts;
  const ax = Math.abs(x);
  _px = x; _py = y; _pz = z;
  return (_parts = { torso: torso(x, y, z), arm: arm(ax, y, z), leg: leg(ax, y, z) });
}
// 肩では胴と一体、脇より下では腕が離れる
export const armFree = (y) => 1 - smooth(Y(335), Y(280), y);

/** 脇から下で、腕と胴が寄り添うくぼみへの近さ(0..1) */
export function armCrease(x, y, z) {
  if (y > Y(280) || y < Y(440) || Math.abs(x) < 0.18) return 0;
  const p = parts(x, y, z);
  return armFree(y) * Math.exp(-Math.max(0, Math.max(p.arm, p.torso) - 0.003) / 0.013);
}

/** 脇から下で腕と胴を切り離す、細い切れ目(正の値=すき間)。くっついたままだと、腕を上げたとき皮が膜のように伸びる */
export const SLIT_TOP = Y(312);
export function armSlit(x, y, z, half) {
  if (y > Y(290) || y < Y(440) || Math.abs(x) < 0.18) return -1;
  const p = parts(x, y, z);
  return lerp(-0.03, half, smooth(Y(292), Y(318), y)) - 0.5 * Math.abs(p.arm - p.torso);
}

/** soft: 陰影用。腕と胴を広くなじませた形(くぼみに硬い影の線が出ないよう、法線だけこちらから取る) */
export function body(x, y, z, soft = false) {
  const p = parts(x, y, z);
  let d = p.torso;
  if (z > 0 && y > 0.5) {
    const s = openingDistance(x, y) + 0.006, front = smooth(0, 0.08, z); // 丸めで広がる分だけ開口を狭めておく
    d -= 0.009 * Math.exp(-(((s - 0.022) / 0.024) ** 2)) * front; // ふちのふくらみ
    d = smax(d, -Math.max(s, -(p.torso + 0.026), -z), 0.021);
  }
  d = smin(d, p.leg, 0.036);
  const f = armFree(y);
  // 肩は胴となじませ、脇から下は丸い腕が丸い胴に寄り添うだけにする(胴は削らない)。
  // 2つの丸みが交わる線が、そのまま腕と体のあいだのくぼみになる
  return smin(d, p.arm, soft ? lerp(0.07, 0.055, f) : lerp(0.06, 0.012, f));
}

export function normal(f, x, y, z, e = 0.0015) {
  const nx = f(x + e, y, z) - f(x - e, y, z), ny = f(x, y + e, z) - f(x, y - e, z), nz = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}
