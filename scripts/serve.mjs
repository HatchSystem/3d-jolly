import http from 'node:http';
import fs from 'node:fs';
const port = Number(process.env.PORT) || 5178;
http.createServer((req, res) => {
  const name = req.url.split('?')[0].slice(1) || 'viewer.html';
  if (!/^[\w-]+\.(html|glb)$/.test(name) || !fs.existsSync(`dist/${name}`)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': name.endsWith('html') ? 'text/html; charset=utf-8' : 'model/gltf-binary', 'cache-control': 'no-store' });
  fs.createReadStream(`dist/${name}`).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
