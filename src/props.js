// 小道具: 日の丸の旗。原点が握る位置、+Y がさお、+X に旗がなびく。寸法と布のたわみは、旗を持つ正本の写真を実測した
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) a.set([c.r, c.g, c.b], k * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}

export const POLE = { top: 0.243, bottom: -0.073, r: 0.0088, ball: 0.0136 };
export function buildFlag() {
  const W = 0.154, H = 0.131, x0 = 0.007, y0 = POLE.top - 0.0117 - H;
  // さおの側で一度ふくらみ、先に向かって少し垂れる。奥行きにも同じ波を入れ、光で布の面が見えるようにする
  const bend = (g, lift) => {
    const P = g.attributes.position;
    for (let k = 0; k < P.count; k++) {
      const t = (P.getX(k) - x0) / W, s = Math.sin(t * Math.PI * 2);
      P.setY(k, P.getY(k) + W * (0.0375 * s - 0.067 * t));
      P.setZ(k, 0.006 * s * (0.4 + 0.6 * t) + lift);
    }
    g.computeVertexNormals();
    return g;
  };
  const parts = [
    paint(new THREE.CylinderGeometry(POLE.r, POLE.r, POLE.top - POLE.bottom, 18).translate(0, (POLE.top + POLE.bottom) / 2, 0), '#b08a5a'),
    paint(new THREE.SphereGeometry(POLE.ball, 20, 14).translate(0, POLE.top, 0), '#b08a5a'),
    paint(bend(new THREE.PlaneGeometry(W, H, 36, 8).translate(x0 + W / 2, y0 + H / 2, 0), 0), '#f7f5ef'),
  ];
  for (const side of [1, -1]) { // 日の丸は布の表裏に1枚ずつ
    const disc = new THREE.CircleGeometry(0.0352, 48).translate(x0 + W / 2 + 0.002, y0 + H / 2, 0);
    if (side < 0) disc.index.array.reverse();
    parts.push(paint(bend(disc, side * 0.0012), '#bf2029'));
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ name: 'Flag', vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
  mesh.name = 'Flag';
  return mesh;
}
