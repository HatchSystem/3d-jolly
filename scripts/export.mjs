// three.js で組み立てたキャラクターを GLB に書き出す
import fs from 'node:fs';
import zlib from 'node:zlib';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCharacter } from '../src/model.js';
import { buildFlag } from '../src/props.js';
import { furTexture } from '../src/furtexture.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
};

function png({ width, height, data }) { // グレー+アルファ 8bit
  const chunk = (type, body) => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(body.length); head.write(type, 4);
    tail.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), body])));
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13), raw = Buffer.alloc(height * (width * 2 + 1));
  ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr.set([8, 4, 0, 0, 0], 8);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 2, (y + 1) * width * 2), y * (width * 2 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** GLTFExporter は Node では画像を書けないので、下毛の模様は書き出したGLBに後から埋め込む */
function embedFurTexture(glb) {
  const src = Buffer.from(glb), jsonLength = src.readUInt32LE(12);
  const json = JSON.parse(src.subarray(20, 20 + jsonLength).toString());
  const shells = json.materials.filter((m) => m.name?.startsWith('FurShell'));
  if (!shells.length) return src;
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const bin = pad(src.subarray(28 + jsonLength), 0), image = png(furTexture());
  json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: image.length });
  json.images = [{ name: 'FurPile', mimeType: 'image/png', bufferView: json.bufferViews.length - 1 }];
  json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  json.textures = [{ name: 'FurPile', sampler: 0, source: 0 }];
  for (const m of shells) (m.pbrMetallicRoughness ??= {}).baseColorTexture = { index: 0 };
  const body = pad(Buffer.concat([bin, image]), 0);
  json.buffers[0].byteLength = body.length;
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20), head = Buffer.alloc(12), h1 = Buffer.alloc(8), h2 = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + body.length, 8);
  h1.writeUInt32LE(text.length); h1.write('JSON', 4); h2.writeUInt32LE(body.length); h2.write('BIN\0', 4);
  return Buffer.concat([head, h1, text, h2, body]);
}

fs.mkdirSync('dist', { recursive: true });
// full: 毛つきの完全版 / lite: 毛なしの軽量版 / flag: 旗だけ
const MODELS = { full: { file: 'jolly.glb' }, lite: { file: 'jolly-lite.glb', options: { fur: 0 } }, flag: { file: 'flag.glb', prop: buildFlag } };
// 例: node scripts/export.mjs lite（省略時はすべて）
const targets = process.argv.slice(2);
for (const { file, options, prop } of (targets.length ? targets : Object.keys(MODELS)).map((k) => MODELS[k])) {
  console.time(file);
  const { group, clips = [] } = prop ? { group: prop() } : buildCharacter(options);
  const glb = embedFurTexture(await new GLTFExporter().parseAsync(group, { binary: true, animations: clips, onlyVisible: false }));
  fs.writeFileSync(`dist/${file}`, glb);
  console.timeEnd(file);
  group.traverse((o) => o.geometry && console.log(' ', o.name, o.geometry.attributes.position.count, 'verts', o.geometry.index.count / 3, 'tris'));
  console.log('  ', (glb.length / 1e6).toFixed(1), 'MB');
}
