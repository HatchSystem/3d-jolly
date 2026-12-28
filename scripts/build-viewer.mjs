// ビューアを作る
//   node scripts/build-viewer.mjs          GLB を埋め込んだ、ダブルクリックで開ける単一HTML (dist/viewer.html)
//   node scripts/build-viewer.mjs --site   Web公開用。GLB は別ファイルのまま読み込む (site/)
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const out = await build({ entryPoints: ['src/viewer.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false });
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
const page = (model) => fs.readFileSync('src/viewer.html', 'utf8').replace('__MODEL__', () => model).replace('__SCRIPT__', () => js);

if (process.argv.includes('--site')) {
  fs.mkdirSync('site', { recursive: true });
  const url = (f) => `${f}?v=${createHash('sha256').update(fs.readFileSync(`dist/${f}`)).digest('hex').slice(0, 10)}`; // モデルが変わったら、ブラウザに残った古いデータを使わせない
  fs.writeFileSync('site/index.html', page(`window.MODEL_URL="${url('jolly.glb')}";window.FLUFFY_URL="${url('jolly-fluffy.glb')}"`));
  for (const f of ['jolly.glb', 'jolly-fluffy.glb', 'jolly-lite.glb', 'flag.glb']) fs.copyFileSync(`dist/${f}`, `site/${f}`);
  console.log('site/index.html');
} else {
  const html = page(`window.MODEL="${fs.readFileSync('dist/jolly.glb').toString('base64')}"`);
  fs.writeFileSync('dist/viewer.html', html);
  console.log('dist/viewer.html', (html.length / 1e6).toFixed(1), 'MB');
}
