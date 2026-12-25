// 範囲取得（Range）に対応した確認用サーバー: node serve.mjs [port] [フォルダー]。フォルダーを省くと、隣に public/ があればそれを（配布用zip）、無ければ ../viewer/ を配信する
import http from 'http'; import fs from 'fs'; import path from 'path';
const near = path.join(import.meta.dirname, 'public'), root = process.argv[3] ? path.resolve(process.argv[3]) : fs.existsSync(near) ? near : path.join(import.meta.dirname, '..', 'viewer'), port = +process.argv[2] || 8080;
const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip' };
http.createServer((q, r) => {
  let p; try { p = path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); } catch { r.writeHead(400).end(); return; }
  const f = path.join(root, /[\\/]$/.test(p) ? p + 'index.html' : p), s = f.startsWith(root + path.sep) && fs.statSync(f, { throwIfNoEntry: false });
  if (!s || !s.isFile()) { r.writeHead(404).end(); return; }
  const h = { 'Content-Type': type[path.extname(f)] || 'application/octet-stream', 'Accept-Ranges': 'bytes' }, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || '');
  let a = 0, b = s.size - 1; if (m) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); if (a > b) { r.writeHead(416, { 'Content-Range': `bytes */${s.size}` }).end(); return; } h['Content-Range'] = `bytes ${a}-${b}/${s.size}`; }
  h['Content-Length'] = b - a + 1; r.writeHead(m ? 206 : 200, h); if (q.method === 'HEAD') r.end(); else fs.createReadStream(f, { start: a, end: b }).pipe(r);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
