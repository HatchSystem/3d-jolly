// 小道具: 日の丸の旗。原点が握る位置、+Y がさお、+X に旗がなびく
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) a.set([c.r, c.g, c.b], k * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}

export function buildFlag() {
  const W = 0.174, H = 0.118, x0 = 0.007, y0 = 0.115;
  const wave = (x) => 0.011 * Math.sin((x - x0) * 30) * ((x - x0) / W) + 0.02 * ((x - x0) / W) ** 2;
  const bend = (g, lift) => {
    const P = g.attributes.position;
    for (let k = 0; k < P.count; k++) P.setZ(k, wave(P.getX(k)) + lift);
    g.computeVertexNormals();
    return g;
  };
  const parts = [
    paint(new THREE.CylinderGeometry(0.0085, 0.0095, 0.335, 14).translate(0, 0.0825, 0), '#b98a55'),
    paint(new THREE.SphereGeometry(0.015, 14, 10).translate(0, 0.258, 0), '#b98a55'),
    paint(bend(new THREE.PlaneGeometry(W, H, 28, 8).translate(x0 + W / 2, y0 + H / 2, 0), 0), '#f7f5ef'),
  ];
  for (const side of [1, -1]) { // 日の丸は布の表裏に1枚ずつ
    const disc = new THREE.CircleGeometry(H * 0.3, 40).translate(x0 + W / 2, y0 + H / 2, 0);
    if (side < 0) disc.index.array.reverse();
    parts.push(paint(bend(disc, side * 0.0012), '#d0202c'));
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ name: 'Flag', vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
  mesh.name = 'Flag';
  return mesh;
}
