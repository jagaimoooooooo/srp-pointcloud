// 開発用の静的サーバー。HTTPの範囲取得(Range)に対応する。使い方: node scripts/serve.mjs [port]
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.argv[2] ?? 8080);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.md': 'text/markdown; charset=utf-8' };

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/') { res.writeHead(302, { Location: '/engine/' }).end(); return; }
    const rel = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
    if (rel.split(sep).some(p => p.startsWith('.'))) { res.writeHead(404).end(); return; }
    let file = join(root, rel);
    if (pathname.endsWith('/')) file = join(file, 'index.html');
    const { size } = await stat(file).then(s => s.isFile() ? s : Promise.reject(new Error('not a file')));
    const head = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    let from = 0, to = size - 1, status = 200;
    if (range) {
      from = Number(range[1]);
      to = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
      status = 206;
      head['Content-Range'] = `bytes ${from}-${to}/${size}`;
    }
    head['Content-Length'] = size ? to - from + 1 : 0;
    res.writeHead(status, head);
    if (req.method === 'HEAD' || !size) res.end(); else createReadStream(file, { start: from, end: to }).pipe(res);
  } catch { res.writeHead(404).end('not found'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/engine/`));
