// GLB を埋め込んだ、ダブルクリックで開ける単一HTMLを作る
import fs from 'node:fs';
import { build } from 'esbuild';

const out = await build({ entryPoints: ['src/viewer.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false });
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
const model = `window.MODEL="${fs.readFileSync('dist/mofu.glb').toString('base64')}"`;
const html = fs.readFileSync('src/viewer.html', 'utf8').replace('__MODEL__', () => model).replace('__SCRIPT__', () => js);
fs.writeFileSync('dist/viewer.html', html);
console.log('dist/viewer.html', (html.length / 1e6).toFixed(1), 'MB');
