import * as THREE from 'three';
import { X, Y, px, parts, armFree, smooth } from './shape.js';

const J = {
  Root: [null, 0, 0, 0],
  Hips: ['Root', 0, Y(440), 0],
  Spine: ['Hips', 0, Y(375), 0],
  Chest: ['Spine', 0, Y(300), 0],
  Head: ['Chest', 0, Y(240), 0],
};
for (const [s, m] of [['L', 1], ['R', -1]]) {
  J[`Arm_${s}`] = ['Chest', m * px(124), Y(270), 0];
  J[`ForeArm_${s}`] = [`Arm_${s}`, m * px(164), Y(345), 0];
  J[`Hand_${s}`] = [`ForeArm_${s}`, m * px(175), Y(395), 0];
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

  const head = smooth(Y(262), Y(222), y);
  const chest = smooth(Y(365), Y(300), y) * (1 - head);
  const spine = smooth(Y(440), Y(370), y) * (1 - head) - chest;
  add('Head', rest * head); add('Chest', rest * chest); add('Spine', rest * Math.max(0, spine));
  add('Hips', rest * (1 - smooth(Y(440), Y(370), y)));

  const hand = 1 - smooth(Y(412), Y(382), y), fore = 1 - smooth(Y(370), Y(320), y);
  add(`Hand_${side}`, arm * hand); add(`ForeArm_${side}`, arm * fore * (1 - hand)); add(`Arm_${side}`, arm * (1 - fore) * (1 - hand));
  const foot = 1 - smooth(Y(512), Y(490), y);
  add(`Foot_${side}`, leg * foot); add(`Leg_${side}`, leg * (1 - foot));

  const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0);
  while (top.length < 4) top.push(['Root', 0]);
  // 8bit正規化しても合計がちょうど255になるようにする
  const q = top.map((e) => Math.round((e[1] / sum) * 255));
  q[0] += 255 - q.reduce((a, b) => a + b);
  return { joints: top.map((e, i) => (q[i] ? ID[e[0]] : 0)), weights: q };
}

// 旗を持つ腕のポーズ(オイラー角)。旗の取り付け位置もここから求める
export const FLAG_POSE = { Arm_L: [-1.0, 0, -0.04], ForeArm_L: [-0.7, 0, -0.42], Hand_L: [-0.2, 0, 0] };

/** 旗をまっすぐ立てて握るための、Hand_L ボーン基準の行列 */
export function flagMatrix() {
  const bones = createBones();
  for (const [n, e] of Object.entries(FLAG_POSE)) bones[ID[n]].rotation.set(...e);
  bones[0].updateMatrixWorld(true);
  const hand = bones[ID.Hand_L].matrixWorld;
  const grip = new THREE.Vector3(0.004, -0.034, 0.012).applyMatrix4(hand);
  const world = new THREE.Matrix4().compose(grip, new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, -0.2, -0.19)), new THREE.Vector3(1, 1, 1));
  return hand.clone().invert().multiply(world);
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
    Arm_L: (t) => [0, 0, 1.75 * smooth(0, 0.18, t) * (1 - smooth(0.84, 1, t))],
    ForeArm_L: (t) => { const g = smooth(0.1, 0.22, t) * (1 - smooth(0.8, 0.95, t)); return [0, 0, g * (0.42 + 0.34 * sin(t, 4))]; },
    Head: (t) => [0, 0, -0.09 * smooth(0, 0.2, t) * (1 - smooth(0.8, 1, t))],
    Spine: (t) => [0, 0, -0.03 * smooth(0, 0.2, t) * (1 - smooth(0.8, 1, t))],
  });

  // 振り出す脚は持ち上げ、つま先を少し上げる
  const liftL = (t) => up(0, sin(t, 1, 0.23)), liftR = (t) => up(0, sin(t, 1, -0.27));
  const walk = clip('Walk', 1, {
    Leg_L: (t) => [-0.48 * sin(t), 0, 0], Leg_R: (t) => [0.48 * sin(t), 0, 0],
    // 足裏が床に沈まないよう、脚の振りを足首で打ち消す
    Foot_L: (t) => [0.46 * sin(t) - 0.5 * liftL(t), 0, 0], Foot_R: (t) => [-0.46 * sin(t) - 0.5 * liftR(t), 0, 0],
    Arm_L: (t) => [0.4 * sin(t), 0, 0.12], Arm_R: (t) => [-0.4 * sin(t), 0, -0.12],
    Hips: (t) => [0.015, 0.06 * sin(t), 0.03 * sin(t, 1, 0.25)],
    Head: (t) => [0, -0.05 * sin(t), -0.03 * sin(t, 1, 0.25)],
  }, { Hips: (t) => [0, -0.004 + 0.012 * Math.abs(sin(t, 1, 0.25)), 0], Leg_L: (t) => [0, 0.06 * liftL(t), 0], Leg_R: (t) => [0, 0.06 * liftR(t), 0] });

  const F = FLAG_POSE;
  const hold = clip('HoldFlag', 4, {
    Arm_L: (t) => [F.Arm_L[0] + 0.03 * sin(t), F.Arm_L[1], F.Arm_L[2]],
    ForeArm_L: (t) => [F.ForeArm_L[0] + 0.04 * sin(t, 2), F.ForeArm_L[1], F.ForeArm_L[2] + 0.05 * sin(t, 2, 0.25)],
    Hand_L: () => F.Hand_L,
    Head: (t) => [0, 0, 0.025 * sin(t)],
    Arm_R: (t) => [0, 0, -0.03 - 0.03 * sin(t, 1, -0.1)],
  }, {}, { Spine: breathe });

  const hop = (t) => { const u = clampHop(t); return 0.17 * 4 * u * (1 - u); };
  const clampHop = (t) => Math.min(1, up(0, (t - 0.25) / 0.45));
  const squash = (t) => { const a = Math.exp(-(((t - 0.17) / 0.07) ** 2)) + 0.8 * Math.exp(-(((t - 0.76) / 0.06) ** 2)); return [1 + 0.07 * a, 1 - 0.1 * a, 1 + 0.07 * a]; };
  const lift = (t) => smooth(0.18, 0.4, t) * (1 - smooth(0.62, 0.85, t));
  const jump = clip('Jump', 1.2, {
    Arm_L: (t) => [0, 0, 1.6 * lift(t)], Arm_R: (t) => [0, 0, -1.6 * lift(t)],
    Leg_L: (t) => [0, 0, 0.14 * lift(t)], Leg_R: (t) => [0, 0, -0.14 * lift(t)],
    Head: (t) => [-0.08 * lift(t), 0, 0],
  }, { Root: (t) => [0, hop(t), 0] }, { Root: squash });

  const times = [0, 2.6, 2.68, 2.76, 2.86, 4];
  const values = times.flatMap((_, i) => Array.from({ length: morphCount }, (_, m) => (m === blinkIndex && (i === 2 || i === 3) ? 1 : 0)));
  const blink = new THREE.AnimationClip('Blink', 4, [new THREE.NumberKeyframeTrack('Face_Features.morphTargetInfluences', times, values)]);
  return [idle, wave, walk, jump, hold, blink];
}
