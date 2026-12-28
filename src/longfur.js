// 毛足の長い版の毛。短い毛(下毛)の上に、垂れて束になる長い毛と、顔のまわりを囲むフードの縁の毛を植える
import * as THREE from 'three';
import { faceRadius, armCrease, clamp, lerp, smooth } from './shape.js';
import { weights } from './rig.js';

const color = (hex) => new THREE.Color(hex);
export const LONG = { length: 0.088, width: 0.00115, lock: 0.04, root: color('#a58169'), tip: color('#f0dfd0') };
export const RUFF = { length: 0.1, width: 0.00105, lock: 0.03, root: color('#c9a98f'), tip: color('#fbeee0'), inner: 0.985, outer: 1.52 };

/**
 * kind: 'coat'(体の長い毛) / 'ruff'(フードの縁)。1本は根元・途中・毛先の3段で、途中から曲がって垂れる。
 * 裏から見ても法線が反転しないよう、表裏の三角形を両方持つ
 */
export function buildLong({ P, N, ao, index }, count, kind, { comb, tuftSeed, noise, rnd }) {
  const ruff = kind === 'ruff', K = ruff ? RUFF : LONG, tris = index.length / 3, cdf = new Float64Array(tris);
  let area = 0;
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => { const i = 3 * index[3 * t + k]; return [P[i], P[i + 1], P[i + 2]]; });
    const m = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3), r = m[2] > 0 && m[1] > 0.5 ? faceRadius(m[0], m[1]) : 9;
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let w = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
    w *= ruff ? (r > K.inner && r < K.outer ? (r < 1.06 ? 5 : lerp(1.7, 0.75, smooth(1, 1.3, r))) : 0) : r < 1.12 || m[1] < 0.012 ? 0 : 1;
    area += w; cdf[t] = area;
  }
  const V = 5, pos = new Float32Array(count * V * 3), nor = new Float32Array(count * V * 3), col = new Uint8Array(count * V * 4), jo = new Uint8Array(count * V * 4), we = new Uint8Array(count * V * 4), idx = new Uint32Array(count * 18);
  const v3 = () => new THREE.Vector3(), [p, n, flow, cc, d0, d1, d2, side, q1, q2, nn, rad] = Array.from({ length: 12 }, v3), c = new THREE.Color();
  for (let s = 0; s < count; s++) {
    const target = rnd() * area; let lo = 0, hi = tris - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < target) lo = m + 1; else hi = m; }
    let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const w = [1 - a - b, a, b], I = [0, 1, 2].map((k) => index[3 * lo + k]), mix = (A, k) => w[0] * A[3 * I[0] + k] + w[1] * A[3 * I[1] + k] + w[2] * A[3 * I[2] + k];
    p.set(mix(P, 0), mix(P, 1), mix(P, 2)); n.set(mix(N, 0), mix(N, 1), mix(N, 2)).normalize();
    const shade = [mix(ao, 0), mix(ao, 1), mix(ao, 2)], sk = weights(p.x, p.y, p.z);
    comb(p, n, flow);
    let len, pull;
    if (ruff) {
      rad.set(p.x, p.y - 0.767, 0).normalize();
      const band = smooth(K.inner, K.outer, faceRadius(p.x, p.y)), curl = 0.35 * noise(p.x * 26, p.y * 26, 3);
      flow.copy(rad).applyAxisAngle(n.set(0, 0, 1), curl); // 縁の毛は顔から放射状に。少しずつ左右へ振って、束を不ぞろいにする
      const side0 = p.clone();
      [, pull] = tuftSeed(side0, n, flow, cc, K.lock);
      len = K.length * lerp(0.72, 1.12, rnd()) * lerp(0.92, 1.08, band) * (1 + 0.18 * noise(p.x * 40, p.y * 40, 9));
      const puff = rnd() - 0.5, brim = 1 - smooth(1, 1.07, faceRadius(p.x, p.y)); // きわの毛は顔の側へも少しかぶさり、切り抜きの線を隠す
      const lash = brim > 0 && rnd() < 0.6; if (lash) len *= lerp(0.22, 0.45, rnd());
      d0.set(0, 0, lerp(1.2, 0.35, band) + 0.7 * puff).addScaledVector(rad, lash ? lerp(-0.5, 0.25, rnd()) : lerp(0.12, 0.9, band)); // 前へ立ち上がり
      d1.set(0, 0, lerp(0.62, -0.12, band) + 0.9 * puff).addScaledVector(flow, 0.9); // 外へ開いて
      d2.set(0, -0.2, lerp(0.12, -0.35, band) + 0.7 * puff).addScaledVector(flow, 1); // 毛先は少し垂れる
      n.set(0, 0.12, lerp(0.85, 0.35, band)).addScaledVector(rad, 0.6).normalize();
    } else {
      [, pull] = tuftSeed(p, n, flow, cc, K.lock);
      const near = p.z > 0 && p.y > 0.5 ? smooth(1.1, 1.5, faceRadius(p.x, p.y)) : 1;
      len = K.length * lerp(0.6, 1.15, rnd()) * (1 + 0.22 * noise(p.x * 30, p.y * 22, p.z * 30)) * lerp(0.55, 1, near) * (1 - 0.55 * armCrease(p.x, p.y, p.z)) * lerp(0.72, 1, smooth(0.7, 0.98, n.y < 0 ? 0 : 1 - n.y * 0.4));
      len *= 1 - 0.7 * (1 - smooth(0.05, 0.1, Math.abs(p.x))) * (1 - smooth(0.2, 0.27, p.y)); // 股の毛は、腰を振っても床に届かない長さ
      len = Math.min(len, 0.012 + 0.6 * p.y); // 足もとの毛は床に届かない長さ
      d0.copy(n).multiplyScalar(lerp(0.55, 0.95, rnd())).addScaledVector(flow, 0.6);
      d1.copy(n).multiplyScalar(0.24).addScaledVector(flow, 1);
      d2.copy(flow).addScaledVector(n, 0.02); d2.y -= 0.35; // 重みで垂れる
    }
    const loose = ruff ? 0.34 : 0.26; for (const d of [d0, d1, d2]) { d.x += (rnd() - 0.5) * loose; d.y += (rnd() - 0.5) * loose; d.z += (rnd() - 0.5) * loose; d.normalize(); }
    q1.copy(p).addScaledVector(d0, 0.3 * len).addScaledVector(d1, 0.18 * len).addScaledVector(cc, 0.35);
    q2.copy(q1).addScaledVector(d1, 0.24 * len).addScaledVector(d2, 0.34 * len).addScaledVector(cc, 0.45);
    const floor = 0.0012 + 0.0002 * (s % 8); q1.y = Math.max(q1.y, floor); q2.y = Math.max(q2.y, floor); p.y = Math.max(p.y, floor);
    side.crossVectors(d1, n).normalize().applyAxisAngle(d1, (rnd() - 0.5) * 1.6).multiplyScalar(K.width * lerp(0.7, 1.35, rnd()));
    const o = s * V, pts = [[p, 1], [p, -1], [q1, 0.95], [q1, -0.95], [q2, 0]];
    nn.copy(n).addScaledVector(d1, 0.15).addScaledVector(cc, -0.55 / K.lock).normalize();
    const lockTone = noise(p.x * 34 + 5, p.y * 24, p.z * 34), v0 = lerp(0.95, 1.04, rnd()) * (1 + (ruff ? 0.05 : 0.1) * lockTone) * (1 + (ruff ? 0.12 : 0.26) * (0.45 - pull)) * (ruff ? 0.96 : 1);
    pts.forEach(([q, k], i) => {
      const t = [0, 0, 0.52, 0.52, 1][i];
      pos.set([q.x + k * side.x, q.y + k * side.y, q.z + k * side.z], 3 * (o + i)); nn.toArray(nor, 3 * (o + i));
      c.copy(K.root).lerp(K.tip, lerp(0.1, 1, t ** 0.75)).multiplyScalar(v0);
      const soft = ruff ? 0.3 * (1 - 0.6 * t) : lerp(1, 0.75, t); // 毛先は体の陰から出ている
      col.set([c.r * lerp(1, shade[0], soft), c.g * lerp(1, shade[1], soft), c.b * lerp(1, shade[2], soft), 1].map((x) => Math.round(clamp(x) * 255)), 4 * (o + i));
      jo.set(sk.joints, 4 * (o + i)); we.set(sk.weights, 4 * (o + i));
    });
    idx.set([o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4, o, o + 3, o + 1, o, o + 2, o + 3, o + 2, o + 4, o + 3], s * 18);
  }
  const g = new THREE.BufferGeometry(), B = THREE.BufferAttribute;
  g.setAttribute('position', new B(pos, 3)); g.setAttribute('normal', new B(nor, 3)); g.setAttribute('color', new B(col, 4, true));
  g.setAttribute('skinIndex', new B(jo, 4)); g.setAttribute('skinWeight', new B(we, 4, true)); g.setIndex(new B(idx, 1));
  return g;
}
