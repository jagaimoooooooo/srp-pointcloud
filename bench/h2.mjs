// HTTP/2 server for bench/cesium.py: viewer/ with byte ranges, over TLS with a certificate made here (browsers speak HTTP/2 only over TLS; Chrome is
// started with --ignore-certificate-errors). As on a real host, many requests share one connection; the test server of test/browser.py speaks
// HTTP/1.0, where Chrome keeps 6 connections. Point cloud files are sent with no-store, so that every run reads them again. Prints the port.
import http2 from 'node:http2'; import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(process.argv[2] || fileURLToPath(new URL('../viewer/', import.meta.url))), // argv[2]: another site, e.g. the viewer/ of the commit before (bench/run.mjs)
      TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8' };

// a self-signed certificate for localhost, in DER by hand (no openssl here)
const tlv = (tag, ...p) => { const b = Buffer.concat(p.map(x => Buffer.from(x))), n = b.length; return Buffer.concat([Buffer.from([tag, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255])]), b]); }, seq = (...p) => tlv(0x30, ...p);
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), alg = seq([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b], [0x05, 0x00]);
const name = seq(tlv(0x31, seq([0x06, 0x03, 0x55, 0x04, 0x03], tlv(0x0c, Buffer.from('localhost'))))), time = s => tlv(0x17, Buffer.from(s));
const tbs = seq(tlv(0x02, crypto.randomBytes(8).fill(1, 0, 1)), alg, name, seq(time('250101000000Z'), time('491231000000Z')), name, publicKey.export({ type: 'spki', format: 'der' }));
const der = seq(tbs, alg, tlv(0x03, [0], crypto.sign('sha256', tbs, privateKey))), cert = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;

const server = http2.createSecureServer({ key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert, allowHTTP1: true }, (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'https://x').pathname), f = path.join(root, p.endsWith('/') ? p + 'index.html' : p), s = f.startsWith(root + path.sep) && fs.statSync(f, { throwIfNoEntry: false });
  if (!s?.isFile()) { res.writeHead(404); return res.end(); }
  const head = { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': /\/(demo-|tiles-)/.test(p) ? 'no-store' : 'max-age=3600' }, m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  if (!m) { res.writeHead(200, { ...head, 'content-length': s.size }); return fs.createReadStream(f).pipe(res); }
  const a = +m[1], b = Math.min(m[2] ? +m[2] : s.size - 1, s.size - 1); res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${s.size}`, 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res);
});
// the port, then the hash of the key: Chrome takes the certificate as valid with --ignore-certificate-errors-spki-list, and only then keeps responses in its cache
server.listen(0, '127.0.0.1', () => console.log(server.address().port + '\n' + crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('base64')));
