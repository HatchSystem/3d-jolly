// three.js で組み立てたキャラクターを GLB に書き出す
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCharacter } from '../src/model.js';
import { buildFlag } from '../src/props.js';
import { furTexture, suedeTexture } from '../src/furtexture.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
};

function png({ width, height, data }) { // 8bit。1画素が2つの値ならグレー+アルファ、3つならRGB
  const chunk = (type, body) => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(body.length); head.write(type, 4);
    tail.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), body])));
    return Buffer.concat([head, body, tail]);
  };
  const row = data.length / height, ihdr = Buffer.alloc(13), raw = Buffer.alloc(height * (row + 1));
  ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr.set([8, row === width * 2 ? 4 : 2, 0, 0, 0], 8);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** GLTFExporter は Node では画像を書けないので、テクスチャは書き出したGLBに後から埋め込む。images は [材質名の先頭, 画像, 拡大縮小のしかた] */
function embed(glb, images) {
  const src = Buffer.from(glb), jsonLength = src.readUInt32LE(12);
  const json = JSON.parse(src.subarray(20, 20 + jsonLength).toString());
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  let bin = pad(src.subarray(28 + jsonLength), 0);
  for (const [name, image, [magFilter, minFilter]] of images) {
    const used = json.materials.filter((m) => m.name?.startsWith(name));
    if (!used.length) continue;
    const bytes = png(image), index = (json.textures ??= []).length;
    json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: bytes.length });
    (json.images ??= []).push({ name, mimeType: 'image/png', bufferView: json.bufferViews.length - 1 });
    (json.samplers ??= []).push({ magFilter, minFilter, wrapS: 10497, wrapT: 10497 });
    json.textures.push({ name, sampler: index, source: index });
    for (const m of used) (m.pbrMetallicRoughness ??= {}).baseColorTexture = { index };
    bin = pad(Buffer.concat([bin, bytes]), 0);
  }
  json.buffers[0].byteLength = bin.length;
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20), head = Buffer.alloc(12), h1 = Buffer.alloc(8), h2 = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8);
  h1.writeUInt32LE(text.length); h1.write('JSON', 4); h2.writeUInt32LE(bin.length); h2.write('BIN\0', 4);
  return Buffer.concat([head, h1, text, h2, bin]);
}

/**
 * 頂点カラーを読まないソフトでも真っ白にならないよう、色を材質にも持たせる(読むソフトでの見え方は同じ)。
 * 色数の少ない部品(目・口・旗)は色見本のテクスチャに移し、毛や肌は、いちばん明るい色を材質の色にして頂点カラーをその割合にする
 */
function materialColors(scene) {
  const palettes = [], c = new THREE.Color();
  scene.traverse(({ geometry: g, material }) => {
    if (!g) return;
    const { color } = g.attributes, id = new Map(), uv = [], max = [0, 0, 0];
    for (let i = 0; i < color.count; i++) {
      const hex = c.fromBufferAttribute(color, i).getHex();
      if (!id.has(hex)) id.set(hex, id.size);
      uv.push(id.get(hex));
      for (let q = 0; q < 3; q++) max[q] = Math.max(max[q], color.getComponent(i, q));
    }
    max.forEach((m, q) => (max[q] = Math.min(1, m))); // glTF の材質の色は 1 まで
    if (id.size <= 8) {
      g.deleteAttribute('color');
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flatMap((k) => [(k + 0.5) / 8, 0.5]), 2));
      const data = new Uint8Array(24);
      [...id.keys()].forEach((hex, k) => data.set([hex >> 16, (hex >> 8) & 255, hex & 255], 3 * k));
      palettes.push([material.name, { width: 8, height: 1, data }, [9728, 9728]]);
    } else {
      for (let i = 0; i < color.count; i++) for (let q = 0; q < 3; q++) color.setComponent(i, q, Math.min(1, color.getComponent(i, q) / max[q]));
      for (const m of [material].flat()) m.color.multiply(c.setRGB(...max));
    }
  });
  return palettes;
}

/** スキンつきメッシュの置き場所は骨だけで決まるので、親を持たせずシーン直下に置く(glTFの推奨) */
function sceneOf(group) {
  const scene = Object.assign(new THREE.Scene(), { name: group.name });
  return scene.add(group, ...group.children.filter((o) => o.isSkinnedMesh));
}

/** 動きを切り替えたとき前の姿勢が残るソフトがあるので、骨を動かすクリップには、他のクリップだけが動かす骨の基本姿勢も入れる */
function holdRest(clips, root) {
  const moved = new Map(clips.flatMap((c) => c.tracks).filter((t) => !t.name.includes('morph')).map((t) => [t.name, t]));
  for (const clip of clips) {
    const own = new Set(clip.tracks.map((t) => t.name));
    if (!clip.tracks.some((t) => moved.has(t.name))) continue;
    for (const [name, { constructor: Track }] of moved) {
      if (own.has(name)) continue;
      const [bone, path] = name.split('.'), rest = root.getObjectByName(bone)[path].toArray();
      clip.tracks.push(new Track(name, [0, clip.duration], [...rest, ...rest]));
    }
  }
  return clips;
}

const exporter = new GLTFExporter().register((writer) => {
  const { processSkin } = writer;
  let skin;
  writer.processSkin = (mesh) => { // 骨はどの部品も同じなので、スキンは1つを使い回す
    skin ??= processSkin.call(writer, mesh);
    writer.json.nodes[writer.nodeMap.get(mesh)].skin = skin;
  };
  return { writeMesh(mesh, def) { def.name = mesh.name; } };
});

fs.mkdirSync('dist', { recursive: true });
// full: 毛つきの完全版 / fluffy: 毛足の長い版 / lite: 毛なしの軽量版 / flag: 旗だけ
const MODELS = { full: { file: 'jolly.glb' }, fluffy: { file: 'jolly-fluffy.glb', options: { fur: 90000, long: 130000, ruff: 42000 } }, lite: { file: 'jolly-lite.glb', options: { fur: 0 } }, flag: { file: 'flag.glb', prop: buildFlag } };
// 例: node scripts/export.mjs lite（省略時はすべて）
const targets = process.argv.slice(2);
for (const { file, options, prop } of (targets.length ? targets : Object.keys(MODELS)).map((k) => MODELS[k])) {
  console.time(file);
  const { group, clips = [] } = prop ? { group: prop() } : buildCharacter(options), scene = sceneOf(group);
  const images = [['FurShell', furTexture(), [9729, 9987]], ['Face_Skin', suedeTexture(), [9729, 9987]], ...materialColors(scene)];
  const glb = embed(await exporter.parseAsync(scene, { binary: true, animations: holdRest(clips, scene), onlyVisible: false }), images);
  fs.writeFileSync(`dist/${file}`, glb);
  console.timeEnd(file);
  scene.traverse((o) => o.geometry && console.log(' ', o.name, o.geometry.attributes.position.count, 'verts', o.geometry.index.count / 3, 'tris'));
  console.log('  ', (glb.length / 1e6).toFixed(1), 'MB');
}
