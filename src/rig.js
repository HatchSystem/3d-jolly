import * as THREE from 'three';
import { Y, px, parts, armFree, smooth } from './shape.js';

const J = {
  Root: [null, 0, 0, 0],
  Hips: ['Root', 0, Y(440), 0],
  Spine: ['Hips', 0, Y(375), 0],
  Chest: ['Spine', 0, Y(300), 0],
  Head: ['Chest', 0, Y(240), 0],
};
for (const [s, m] of [['L', 1], ['R', -1]]) {
  J[`Arm_${s}`] = ['Chest', m * px(124), Y(270), -0.029];
  J[`ForeArm_${s}`] = [`Arm_${s}`, m * px(164), Y(345), -0.04];
  J[`Hand_${s}`] = [`ForeArm_${s}`, m * px(175), Y(395), -0.034];
  J[`Leg_${s}`] = ['Hips', m * px(62), Y(452), 0];
  J[`Foot_${s}`] = [`Leg_${s}`, m * px(62), Y(503), 0];
}
export const JOINTS = J;
const NAMES = Object.keys(J);
const ID = Object.fromEntries(NAMES.map((n, i) => [n, i]));

export function createBones() {
  const bones = NAMES.map((n) => Object.assign(new THREE.Bone(), { name: n }));
  NAMES.forEach((n, i) => {
    const [p, x, y, z] = J[n];
    if (p) {
      const q = J[p];
      bones[ID[p]].add(bones[i]);
      bones[i].position.set(x - q[1], y - q[2], z - q[3]);
    }
  });
  return bones;
}

/** 部位までの距離から4ボーン分のウェイトを求める */
export function weights(x, y, z) {
  const p = parts(x, y, z), side = x >= 0 ? 'L' : 'R';
  const w = {};
  const add = (n, v) => { if (v > 1e-4) w[n] = (w[n] || 0) + v; };
  const free = armFree(y);
  const range = 0.05 * (1 - free) + 0.006 * free;
  const arm = smooth(-range, range, p.torso - p.arm);
  const leg = (1 - arm) * smooth(-0.03, 0.03, p.torso - p.leg);
  const rest = 1 - arm - leg;

  // 肩では頭の骨の効きをもっと上から、ゆるやかに始める。頭を手の側へ傾けたとき、上げた腕とぶつかって皮が裏返り、毛が内側を向くのを防ぐ
  const up = 24 * smooth(0.18, 0.235, Math.abs(x)), head = smooth(Y(262 - up), Y(222 - 3.2 * up), y);
  const chest = smooth(Y(365), Y(300), y) * (1 - head);
  const spine = smooth(Y(440), Y(370), y) * (1 - head) - chest;
  add('Head', rest * head); add('Chest', rest * chest); add('Spine', rest * Math.max(0, spine));
  add('Hips', rest * (1 - smooth(Y(440), Y(370), y)));

  const hand = 1 - smooth(Y(412), Y(382), y), fore = 1 - smooth(Y(370), Y(320), y);
  add(`Hand_${side}`, arm * hand); add(`ForeArm_${side}`, arm * fore * (1 - hand)); add(`Arm_${side}`, arm * (1 - fore) * (1 - hand));
  const foot = 1 - smooth(Y(506), Y(486), y); // かかとまでは足の骨だけで動かし、歩くときに床へ沈まないようにする
  add(`Foot_${side}`, leg * foot); add(`Leg_${side}`, leg * (1 - foot));

  const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0);
  while (top.length < 4) top.push(['Root', 0]);
  // 8bit正規化しても合計がちょうど255になるようにする
  const q = top.map((e) => Math.round((e[1] / sum) * 255));
  q[0] += 255 - q.reduce((a, b) => a + b);
  return { joints: top.map((e, i) => (q[i] ? ID[e[0]] : 0)), weights: q };
}

// 旗を持つ腕のポーズ(オイラー角)。旗を持つ正本の写真のカメラを求め、こぶしの輪郭が重なる角度を探した値
export const FLAG_POSE = { Arm_L: [-1.1, -0.11, -0.18], ForeArm_L: [-0.84, 0.07, -0.16], Hand_L: [0.03, -0.19, 0.05] };
const FIST = 0.83; // 正本の握った手は、下ろした手より小さく丸い
// 同じ写真のさおの線から求めた、旗の位置と向き
const FLAG_AT = new THREE.Vector3(0.2721, 0.4807, 0.2736), FLAG_TILT = new THREE.Euler(0.243, -0.04, -0.154);

/** 旗を正本と同じ位置・傾きで握るための、Hand_L ボーン基準の行列 */
export function flagMatrix() {
  const bones = createBones();
  for (const [n, e] of Object.entries(FLAG_POSE)) bones[ID[n]].rotation.set(...e);
  bones[ID.ForeArm_L].scale.setScalar(FIST);
  bones[0].updateMatrixWorld(true);
  const world = new THREE.Matrix4().compose(FLAG_AT, new THREE.Quaternion().setFromEuler(FLAG_TILT), new THREE.Vector3(1, 1, 1));
  return bones[ID.Hand_L].matrixWorld.clone().invert().multiply(world);
}

// ---- アニメーション --------------------------------------------------------------
const TAU = Math.PI * 2;
function clip(name, duration, rot = {}, pos = {}, scale = {}, fps = 24) {
  const n = Math.round(duration * fps), times = Array.from({ length: n + 1 }, (_, i) => (i / n) * duration);
  const tracks = [];
  const e = new THREE.Euler(), q = new THREE.Quaternion();
  for (const [b, f] of Object.entries(rot))
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, times.flatMap((t) => q.setFromEuler(e.set(...f(t / duration))).toArray())));
  for (const [b, f] of Object.entries(pos)) {
    const [par, x, y, z] = J[b], o = par ? J[par] : [0, 0, 0, 0];
    tracks.push(new THREE.VectorKeyframeTrack(`${b}.position`, times, times.flatMap((t) => { const d = f(t / duration); return [x - o[1] + d[0], y - o[2] + d[1], z - o[3] + d[2]]; })));
  }
  for (const [b, f] of Object.entries(scale)) tracks.push(new THREE.VectorKeyframeTrack(`${b}.scale`, times, times.flatMap((t) => f(t / duration))));
  return new THREE.AnimationClip(name, duration, tracks);
}

export function createClips(morphCount, blinkIndex) {
  const sin = (t, k = 1, p = 0) => Math.sin(TAU * (t * k + p));
  const up = Math.max;
  const breathe = (t) => { const s = 1 + 0.012 * sin(t); return [s, 1 + 0.006 * sin(t), s]; };

  const idle = clip('Idle', 4, {
    Head: (t) => [0.015 * sin(t, 1, 0.1), 0, 0.02 * sin(t, 1, 0.25)],
    Arm_L: (t) => [0, 0, 0.03 + 0.03 * sin(t, 1, -0.1)],
    Arm_R: (t) => [0, 0, -0.03 - 0.03 * sin(t, 1, -0.1)],
  }, {}, { Spine: breathe });

  const wave = clip('Wave', 2.4, {
    // 制作資料の「あいさつ」と同じく、ひじを曲げて手を顔の横に上げ、手先を左右に振る
    Arm_L: (t) => { const g = smooth(0, 0.18, t) * (1 - smooth(0.84, 1, t)); return [-0.3 * g, -0.5 * g, 0.7 * g]; },
    ForeArm_L: (t) => { const g = smooth(0.04, 0.2, t) * (1 - smooth(0.82, 0.97, t)); return [-0.45 * g, -0.25 * g, g * (1.45 + 0.26 * sin(t, 4))]; },
    Head: (t) => [0, 0, -0.09 * smooth(0, 0.2, t) * (1 - smooth(0.8, 1, t))],
    Spine: (t) => [0, 0, -0.03 * smooth(0, 0.2, t) * (1 - smooth(0.8, 1, t))],
  });

  // 歩き: 1周期を8つの姿でなめらかにつなぐ。最初の姿は、歩く正本の写真(右足を前へ上げた瞬間)に合わせてある。左足は半周期遅れ
  const FOOT_Z = [0.13, 0.108, 0.06, 0.02, -0.02, -0.058, -0.07, 0.02]; // 足首の前後の位置
  const LEG_X = [-0.46, -0.36, -0.2, -0.08, 0.04, 0.2, 0.26, -0.12], TOE = [-0.36, -0.14, 0, 0, 0, 0.1, 0.36, 0.05]; // 脚の傾き、足裏の傾き(負でつま先が上がる)
  const CLEAR = [0.02, 0, 0, 0, 0, 0, 0.012, 0.04]; // 足裏のいちばん低いところの高さ
  const loop = (keys, t) => { const n = keys.length, u = (((t % 1) + 1) % 1) * n, i = Math.floor(u), f = u - i, k = (j) => keys[(i + j + n) % n]; return 0.5 * (2 * k(0) + (k(1) - k(-1)) * f + (2 * k(-1) - 5 * k(0) + 4 * k(1) - k(2)) * f * f + (3 * k(0) - k(-1) - 3 * k(1) + k(2)) * f ** 3); };
  const bob = (t) => 0.008 * sin(t, 2, 0.05), shin = J.Leg_R[2] - J.Foot_R[2];
  const SOLE = []; // 足裏の輪郭(足首から見た前後と高さ)。形の定義から直に求める
  for (let z = -0.2; z <= 0.2; z += 0.01) for (let y = -0.01; y < 0.05; y += 0.0005) if (parts(J.Foot_L[1], y, z).leg < 0) { SOLE.push([z, y - J.Foot_R[2]]); break; }
  // 足裏が床に沈んだり浮いたりしないよう、傾けた足の最も低い点から脚の付け根の上げ下げを逆算する
  const gait = (foot, leg, sole, clear, height) => (t) => {
    const a = loop(leg, t), toe = loop(sole, t);
    const low = J.Leg_R[2] - shin * Math.cos(a) + Math.min(...SOLE.map(([z, y]) => y * Math.cos(toe) - z * Math.sin(toe)));
    return { leg: [a, 0, 0], foot: [toe - a, 0, 0], move: [0, up(0, loop(clear, t)) - low - height(t), loop(foot, t) + shin * Math.sin(a)] };
  };
  const step = gait(FOOT_Z, LEG_X, TOE, CLEAR, bob);
  const walk = clip('Walk', 1, {
    Leg_R: (t) => step(t).leg, Leg_L: (t) => step(t + 0.5).leg, Foot_R: (t) => step(t).foot, Foot_L: (t) => step(t + 0.5).foot,
    Arm_L: (t) => [-0.26 * sin(t), 0, 0.07], Arm_R: (t) => [0.26 * sin(t), 0, -0.07],
    Spine: (t) => [0.02, 0.07 * sin(t, 1, 0.25), 0.025 * sin(t)],
    Head: (t) => [0.03, 0.03 * sin(t, 1, 0.25), -0.025 * sin(t)],
  }, { Hips: (t) => [0, bob(t), 0], Leg_L: (t) => step(t + 0.5).move, Leg_R: (t) => step(t).move });

  // 走り: 歩きと同じ8つの姿のつなぎ方で、前へ傾き、ひじを曲げて腕を大きく振る。足が床を離れて両足とも浮く瞬間が、1周期に2回ある
  // 右足は 0 で前に着き、0.35 あたりで後ろへ蹴り、そのあと裏を後ろへ返して前へ運ぶ
  const rise = (t) => 0.024 * (1 - Math.cos(TAU * 2 * (t - 0.17))); // 体の上下。片足に乗ったとき最も低く、両足が浮いたとき最も高い
  const stride = gait([0.1, 0.045, -0.03, -0.1, -0.135, -0.06, 0.06, 0.125], [-0.42, -0.18, 0.1, 0.42, 0.55, 0.15, -0.35, -0.55], [-0.12, 0, 0.03, 0.42, 0.75, 0.45, 0.02, -0.25], [0, 0, 0, 0.022, 0.06, 0.06, 0.045, 0.028], rise);
  const pump = (t, m) => m * Math.cos(TAU * (t - 0.02)); // 腕の振り。反対側の足と一緒に前へ出る(1=前)
  const run = clip('Run', 0.64, {
    Leg_R: (t) => stride(t).leg, Leg_L: (t) => stride(t + 0.5).leg, Foot_R: (t) => stride(t).foot, Foot_L: (t) => stride(t + 0.5).foot,
    Arm_L: (t) => [-0.2 - 0.62 * pump(t, 1), 0, 0.26], Arm_R: (t) => [-0.2 - 0.62 * pump(t, -1), 0, -0.26],
    ForeArm_L: (t) => [-0.85 - 0.2 * pump(t, 1), -0.15, 0], ForeArm_R: (t) => [-0.85 - 0.2 * pump(t, -1), 0.15, 0],
    Spine: (t) => [0.15, -0.08 * pump(t, 1), 0.03 * sin(t, 1, 0.08)], Chest: (t) => [0.07, -0.06 * pump(t, 1), 0],
    Head: (t) => [-0.12 + 0.025 * Math.cos(TAU * 2 * (t - 0.1)), 0.1 * pump(t, 1), -0.03 * sin(t, 1, 0.08)],
  }, { Root: (t) => [0, rise(t), 0], Leg_L: (t) => stride(t + 0.5).move, Leg_R: (t) => stride(t).move }, {}, 50);

  // 前転: 手をついて頭から丸まり、背中、おしりの順に床へ着けて1回転し、足で立つ。歩きと同じく、その場で回る(前へ進む分は差し引く)
  // 体は腰を軸に回し、各瞬間の体の表面でいちばん低い点が床に着くように、高さを逆算する
  const curve = (...keys) => (t) => { // [時刻, 値] の列を、行き過ぎのないなめらかな線でつなぐ
    const n = keys.length, i = Math.min(n - 2, up(0, keys.findLastIndex(([k]) => k <= t))), slope = (j) => (keys[j + 1][1] - keys[j][1]) / (keys[j + 1][0] - keys[j][0]);
    const at = (j) => { if (j < 1 || j > n - 2) return 0; const a = slope(j - 1), b = slope(j); return a * b > 0 ? (2 * a * b) / (a + b) : 0; };
    const [t0, a] = keys[i], [t1, b] = keys[i + 1], h = t1 - t0, u = Math.min(1, (t - t0) / h);
    return a * (1 + 2 * u) * (1 - u) ** 2 + b * u * u * (3 - 2 * u) + h * u * (1 - u) * (at(i) * (1 - u) - at(i + 1) * u);
  };
  const tumble = curve([0, 0], [0.08, 0.04], [0.22, 0.85], [0.34, 1.95], [0.48, 3.5], [0.6, 4.85], [0.71, 5.8], [0.8, TAU + 0.07], [0.9, TAU], [1, TAU]); // 腰の回転
  const curl = curve([0, 0], [0.08, 0.2], [0.22, 1], [0.34, 1.2], [0.6, 1.2], [0.71, 0.75], [0.8, 0.12], [0.9, 0], [1, 0]); // 背中の丸まり
  const tuck = curve([0, 0], [0.08, -0.06], [0.22, -0.75], [0.34, -0.7], [0.48, -0.95], [0.62, -0.95], [0.71, -0.35], [0.8, -0.07], [0.9, 0], [1, 0]); // 脚のたたみ
  const crouch = curve([0, 0], [0.1, 0.045], [0.24, 0.02], [0.36, 0.03], [0.62, 0.04], [0.73, 0.045], [0.84, 0], [1, 0]); // 脚を体へ引き込む量
  const reach = curve([0, 0], [0.07, 0.25], [0.2, -1.7], [0.3, -2.1], [0.44, -1.25], [0.6, -1.1], [0.72, -1.3], [0.84, -0.35], [0.94, 0], [1, 0]), elbow = curve([0, 0], [0.2, -0.15], [0.3, -0.25], [0.44, -0.8], [0.6, -0.8], [0.72, -0.25], [0.9, 0], [1, 0]);
  const flat = (t) => { const a = tumble(t), r = a > Math.PI ? a - TAU : a; return Math.max(-0.7, Math.min(0.7, -(r + tuck(t)))) * (1 - smooth(1, 2, a) * (1 - smooth(4.8, 5.6, a))); }; // 着いている足の裏を床と平行にする
  const spread = (t, m) => m * 0.16 * smooth(0, 0.2, t) * (1 - smooth(0.8, 0.95, t));
  const rollRot = {
    Hips: (t) => [tumble(t), 0, 0], Spine: (t) => [0.34 * curl(t), 0, 0], Chest: (t) => [0.3 * curl(t), 0, 0], Head: (t) => [0.36 * curl(t), 0, 0],
    Leg_L: (t) => [tuck(t), 0, 0], Leg_R: (t) => [tuck(t), 0, 0], Foot_L: (t) => [flat(t), 0, 0], Foot_R: (t) => [flat(t), 0, 0],
    Arm_L: (t) => [reach(t), 0, spread(t, 1)], Arm_R: (t) => [reach(t), 0, spread(t, -1)], ForeArm_L: (t) => [elbow(t), 0, 0], ForeArm_R: (t) => [elbow(t), 0, 0],
  };
  // 体の表面の点と、それを動かす骨。左右対称なので左半分だけ
  const SKIN = [], FLUFF = 0.012; // 足裏のほかは毛の厚みの分だけ浮かせる
  const solid = (x, y, z) => { const p = parts(x, y, z); return Math.min(p.torso, p.arm, p.leg) < 0; };
  for (let x = 0; x < 0.45; x += 0.03) {
    const keep = (y, z) => { const w = weights(x, y, z); SKIN.push([new THREE.Vector3(x, y, z), w.joints, w.weights, y > 0.06 ? FLUFF : 0]); };
    for (let y = 0.02; y < 1.02; y += 0.02) for (const s of [1, -1]) for (let z = 0.36; z > -0.1; z -= 0.005) if (solid(x, y, s * z)) { keep(y, s * z); break; }
    for (let z = -0.3; z <= 0.3; z += 0.02) { for (let y = -0.01; y < 0.3; y += 0.002) if (solid(x, y, z)) { keep(y, z); break; } for (let y = 1.03; y > 0.7; y -= 0.004) if (solid(x, y, z)) { keep(y, z); break; } }
  }
  const puppet = createBones(), inverse = puppet.map((_, i) => new THREE.Matrix4().makeTranslation(-J[NAMES[i]][1], -J[NAMES[i]][2], -J[NAMES[i]][3]));
  const rollAt = (t) => {
    for (const [b, f] of Object.entries(rollRot)) puppet[ID[b]].rotation.set(...f(t));
    for (const s of ['L', 'R']) puppet[ID[`Leg_${s}`]].position.y = J[`Leg_${s}`][2] - J.Hips[2] + crouch(t);
    puppet[0].updateMatrixWorld(true);
    const m = puppet.map((b, i) => b.matrixWorld.clone().multiply(inverse[i])), v = new THREE.Vector3();
    let low = 9, mid = 0;
    for (const [p, joints, w, fluff] of SKIN) {
      let y = 0, z = 0;
      joints.forEach((j, i) => { if (w[i]) { v.copy(p).applyMatrix4(m[j]); y += v.y * w[i] / 255; z += v.z * w[i] / 255; } });
      low = Math.min(low, y - fluff); mid += z / SKIN.length;
    }
    const foot = v.set(0, 0, 0).applyMatrix4(puppet[ID.Foot_L].matrixWorld).z, a = tumble(t), over = smooth(0, 0.8, a) * (1 - smooth(4.2, 5.6, a)); // 起き上がって足で立つ間は足を、かがんで転がる間は体の中心を、その場に留める
    return [0, -low, -(foot + (mid - foot) * over)];
  };
  const roll = clip('Roll', 2.3, rollRot, { Hips: rollAt, Leg_L: (t) => [0, crouch(t), 0], Leg_R: (t) => [0, crouch(t), 0] }, {}, 40);

  const F = FLAG_POSE;
  const hold = clip('HoldFlag', 4, {
    Arm_L: (t) => [F.Arm_L[0] + 0.03 * sin(t), F.Arm_L[1], F.Arm_L[2]],
    ForeArm_L: (t) => [F.ForeArm_L[0] + 0.04 * sin(t, 2), F.ForeArm_L[1], F.ForeArm_L[2] + 0.05 * sin(t, 2)],
    Hand_L: () => F.Hand_L,
    Head: (t) => [0, 0, 0.025 * sin(t)],
    Arm_R: (t) => [0, 0, -0.03 - 0.03 * sin(t, 1, -0.1)],
  }, {}, { Spine: breathe, ForeArm_L: () => [FIST, FIST, FIST] });

  const hop = (t) => { const u = clampHop(t); return 0.17 * 4 * u * (1 - u); };
  const clampHop = (t) => Math.min(1, up(0, (t - 0.25) / 0.45));
  const squash = (t) => { const a = Math.exp(-(((t - 0.17) / 0.07) ** 2)) + 0.8 * Math.exp(-(((t - 0.76) / 0.06) ** 2)); return [1 + 0.07 * a, 1 - 0.1 * a, 1 + 0.07 * a]; };
  const lift = (t) => smooth(0.18, 0.4, t) * (1 - smooth(0.62, 0.85, t));
  const jump = clip('Jump', 1.2, {
    Arm_L: (t) => [0, 0, 1.6 * lift(t)], Arm_R: (t) => [0, 0, -1.6 * lift(t)],
    Leg_L: (t) => [0, 0, 0.14 * lift(t)], Leg_R: (t) => [0, 0, -0.14 * lift(t)],
    Head: (t) => [-0.08 * lift(t), 0, 0],
  }, { Root: (t) => [0, hop(t), 0] }, { Root: squash });

  // 謎ダンス(529摇): 足を床につけたまま、1.8秒(4拍)でひと回り。腰は左へは1回で振り切り、右へ戻るときは同じ幅の2回に分けて振る(中央まで → 少し戻る → 右の端まで)。
  // 腕は1拍ごとに入れ替わる。その拍の側の手は胸の前、反対の腕は外へ振る
  const sway = (t, late = 0) => Math.tanh(1.8 * sin(t, 2, -late)) / Math.tanh(1.8); // 腕の拍。-1(右) ～ 1(左)。端で一瞬止まる
  const BEATS = [1, -0.1, 0.15, -1]; // 各拍での腰の位置。右への1振り目は中央で止め、2振り目と同じ幅にする
  const push = (t) => { const u = (((t - 0.125) % 1) + 1) % 1 * 4, k = Math.floor(u), a = BEATS[k], b = BEATS[(k + 1) % 4]; return a + (b - a) * smooth(0.1, 0.9, u - k); };
  const lean = (t) => 0.75 * push(t) + 0.25 * sway(t); // 体の傾き
  const HIP = 0.085, TILT = 0.13, STANCE = 0.034, LEAN = 0.55, SLIDE = 0.3; // 腰の横移動、腰の傾き、足を開く幅、脚の傾きと位置のずらし方
  const hips = (t) => { return [HIP * push(t), -0.01 * push(t) ** 2 - 0.008 * (1 - Math.cos(TAU * (4 * t - 0.5))), 0]; };
  // 足首を床の同じ場所に残す。脚だけを深く傾けると付け根の皮がとがるので、傾きは控えめにし、残りは脚と足首の位置をずらしてまかなう
  const plant = (t, m) => {
    const [hx, hy] = hips(t), r = TILT * lean(t), [, lx, ly] = J.Leg_L, [, , fy] = J.Foot_L, base = J.Hips[2];
    const local = (x, y, a) => [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a)];
    const jx = hx + m * lx * Math.cos(r) - (ly - base) * Math.sin(r), jy = base + hy + m * lx * Math.sin(r) + (ly - base) * Math.cos(r), gap = m * (lx + STANCE) - jx;
    const a = LEAN * Math.atan2(gap, jy - fy), x = jx + SLIDE * gap, y = jy + 0.7 * (ly - jy); // a: 脚の傾き、(x, y): 脚の付け根
    const top = local(x - hx, y - base - hy, r), end = local(m * (lx + STANCE) - x, fy - y, a);
    return { leg: [0, 0, a - r], foot: [0, 0, -a], move: [top[0] - m * lx, top[1] - (ly - base), 0], ankle: [end[0], end[1] + shin, 0] };
  };
  const near = (t, m) => (1 + m * sway(t, 0.02)) / 2; // その側の手が胸の前にある割合。拍よりわずかに遅れる
  const mix = (a, b, k, m) => a.map((v, i) => (v + (b[i] - v) * k) * (i ? m : 1));
  const CHEST_ARM = [-1.5, -0.7, -0.37], CHEST_FORE = [-0.48, -0.08, -0.54]; // 手を胸に添える角度
  const dance = clip('Dance', 1.8, {
    Hips: (t) => [0, 0, TILT * lean(t)], Spine: (t) => [0, 0.05 * sway(t), 0.2 * lean(t)], Chest: (t) => [0, -0.1 * sway(t), 0.1 * lean(t)],
    Head: (t) => [0.03 * sin(t, 4, 0.1), 0.05 * sway(t, 0.03), -0.3 * lean(t - 0.015)],
    Leg_L: (t) => plant(t, 1).leg, Leg_R: (t) => plant(t, -1).leg, Foot_L: (t) => plant(t, 1).foot, Foot_R: (t) => plant(t, -1).foot,
    Arm_L: (t) => mix([0.2, 0, 0.95], CHEST_ARM, near(t, 1), 1), Arm_R: (t) => mix([0.2, 0, 0.95], CHEST_ARM, near(t, -1), -1),
    ForeArm_L: (t) => mix([-0.1, 0, 0.3], CHEST_FORE, near(t, 1), 1), ForeArm_R: (t) => mix([-0.1, 0, 0.3], CHEST_FORE, near(t, -1), -1),
  }, {
    Hips: hips, Leg_L: (t) => plant(t, 1).move, Leg_R: (t) => plant(t, -1).move, Foot_L: (t) => plant(t, 1).ankle, Foot_R: (t) => plant(t, -1).ankle,
    Arm_L: (t) => [0.03 * near(t, 1), 0, 0.03 * near(t, 1)], Arm_R: (t) => [-0.03 * near(t, -1), 0, 0.03 * near(t, -1)],
  }, {}, 30);

  // 表情に合わせる身ぶり(設定シートの表情の絵)。手がほほや口元に触れ、顔や体にめり込まない角度を計算で探した値。
  // 手はひじを下にして、下から上へ添える。腕が短いので、肩とひじを少し前へ出し、口元に手をやるときは上半身を手の側から前へひねる
  const PALM = 1.12; // 顔に添えた手は、正本では下ろした手より大きく丸い
  const flip = (v, m) => v.map((a, i) => (i ? m * a : a)), shift = ([x, y, z], m) => [m * x, y, z];
  const gesture = (name, { head, spine = 0, twist = 0, grow = 1, arm, fore, hand, slide, elbow, hands = [] }) => {
    const rot = { Head: (t) => [head[0] + 0.012 * sin(t, 1, 0.1), head[1], head[2] + 0.012 * sin(t, 1, 0.25)], Spine: () => [spine, twist / 2, 0], Chest: () => [0, twist / 2, 0] }, pos = {}, scale = { Spine: breathe };
    for (const m of [1, -1]) {
      const s = m > 0 ? 'L' : 'R';
      if (!hands.includes(s)) { rot[`Arm_${s}`] = (t) => [0, 0, m * (0.03 + 0.03 * sin(t, 1, -0.1))]; continue; }
      rot[`Arm_${s}`] = (t) => { const a = flip(arm, m); return [a[0] + 0.012 * sin(t), a[1], a[2]]; };
      rot[`ForeArm_${s}`] = () => flip(fore, m); rot[`Hand_${s}`] = () => flip(hand, m); pos[`Arm_${s}`] = () => shift(slide, m); pos[`ForeArm_${s}`] = () => shift(elbow, m); scale[`Arm_${s}`] = () => [grow, grow, grow]; scale[`Hand_${s}`] = () => [PALM, PALM, PALM];
    }
    return clip(name, 4, rot, pos, scale);
  };
  const gestures = [
    gesture('PoseSurprised', { head: [0, 0, 0], hands: ['L', 'R'], grow: 1.1, arm: [-1.477, 0.056, -0.461], fore: [0.264, 0.644, -1.444], hand: [-0.198, -0.157, -0.179], slide: [0.046, 0.039, 0.046], elbow: [0.008, -0.05, 0.008] }),
    gesture('PoseShy', { head: [0.1, 0, 0.06] }),
    gesture('PoseThinking', { head: [0.05, -0.3, 0.2], hands: ['R'], twist: 0.36, grow: 1.12, arm: [-1.306, -0.09, -0.413], fore: [0.168, 0.695, -1.55], hand: [-0.319, -0.396, -0.073], slide: [0.046, 0.007, 0.046], elbow: [0.03, -0.041, 0.009] }),
    gesture('PoseSlightlySad', { head: [0.06, 0.3, 0], hands: ['L'], twist: -0.36, grow: 1.12, arm: [-1.272, -0.1, -0.417], fore: [0.081, 0.763, -1.494], hand: [-0.345, -0.37, -0.119], slide: [0.046, 0.01, 0.046], elbow: [0.031, -0.04, 0.008] }),
    gesture('PoseSad', { head: [0.2, 0, 0], spine: 0.04 }),
  ];

  const times = [0, 2.6, 2.68, 2.76, 2.86, 4];
  const values = times.flatMap((_, i) => Array.from({ length: morphCount }, (_, m) => (m === blinkIndex && (i === 2 || i === 3) ? 1 : 0)));
  const blink = new THREE.AnimationClip('Blink', 4, [new THREE.NumberKeyframeTrack('Face_Features.morphTargetInfluences', times, values)]);
  return [idle, wave, walk, run, jump, roll, hold, dance, ...gestures, blink];
}
