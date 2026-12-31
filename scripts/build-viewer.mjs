// ビューアを作る。モデルは小さく詰めて渡し、ブラウザで GLB に戻す
//   node scripts/build-viewer.mjs          GLB を埋め込んだ、ダブルクリックで開ける単一HTML (dist/viewer.html)
//   node scripts/build-viewer.mjs --site   Web公開用。モデルは別ファイルのまま読み込む (site/)
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { pack } from './pack.mjs';

const out = await build({ entryPoints: ['src/viewer.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false });
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
const page = (model) => fs.readFileSync('src/viewer.html', 'utf8').replace('__MODEL__', () => model).replace('__SCRIPT__', () => js);
const model = pack(fs.readFileSync('dist/jolly.glb'));

if (process.argv.includes('--site')) {
  fs.mkdirSync('site', { recursive: true });
  const version = createHash('sha256').update(model).digest('hex').slice(0, 10); // モデルが変わったら、ブラウザに残った古いデータを使わせない
  fs.writeFileSync('site/index.html', page(`window.MODEL_URL="jolly.bin?v=${version}";window.MODEL_SIZE=${model.length}`));
  fs.writeFileSync('site/jolly.bin', model);
  for (const f of ['jolly.glb', 'jolly-lite.glb', 'flag.glb']) fs.copyFileSync(`dist/${f}`, `site/${f}`);
  console.log('site/index.html', 'モデル', (model.length / 1e6).toFixed(1), 'MB');
} else {
  const html = page(`window.MODEL="${model.toString('base64')}"`);
  fs.writeFileSync('dist/viewer.html', html);
  console.log('dist/viewer.html', (html.length / 1e6).toFixed(1), 'MB');
}
