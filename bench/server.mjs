// How a server holds out when many people look at a point cloud at once (#172): every client has an HTTP/2 connection of its own and reads the byte ranges
// that srp-cesium.mjs reads for the opening and five jumps (bench/ranges.py writes them down once), with a pause between the views. No browser: nothing is decoded or drawn.
// Without --url it measures the small server of bench/cesium.py on this PC, which tells about the tool and not about a real host.
//   npm run bench:server -- --url https://my.server/demo-srp.bin --mine --clients 1 5 10 25 50
import http2 from 'node:http2'; import fs from 'node:fs'; import os from 'node:os'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { spawn, spawnSync, execFileSync } from 'node:child_process'; import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const AT_ONCE = 48, SILENT = 30e3, now = () => performance.now(), sleep = ms => new Promise(ok => setTimeout(ok, ms)); // AT_ONCE: BUSY of srp-cesium.mjs
const pick = (v, q) => v.length ? v[Math.min(v.length - 1, Math.floor(v.length * q))] : NaN;

// ---------- one client
async function client({ url, steps, size, cold, kbps, pause, insecure }, id) {
  const u = new URL(url), out = { first: null, views: [], req: [], bytes: 0, failed: {}, cache: {}, slow: !!kbps }, fail = x => { out.failed[x] = (out.failed[x] || 0) + 1; }; let s = null; const t0 = now();
  // windows as large as those of a browser, or HTTP/2 itself would hold the data back. A slow client has small ones, so that the server feels it
  const connect = () => new Promise((ok, no) => { const c = http2.connect(u.origin, { rejectUnauthorized: !insecure, settings: { initialWindowSize: kbps ? 65535 : 6291456 } }), to = setTimeout(() => { c.destroy(); no(new Error('no connection in 30 s')); }, SILENT); c.once('connect', () => { clearTimeout(to); if (!kbps) c.setLocalWindowSize(15728640); ok(c); }); c.on('error', x => { clearTimeout(to); no(x); }); });
  let next = 0; // slow client: when it takes the next bytes
  const get = (a, b, n) => new Promise(ok => {
    const t = now(); let head = 0, got = 0, over = false, timer; const end = why => { if (over) return; over = true; clearTimeout(timer); if (why) { fail(why); r?.close(); } else out.req.push([head - t, now() - t]); ok(); }, alive = () => { clearTimeout(timer); timer = setTimeout(() => end('nothing for 30 s'), SILENT); }; let r = null;
    try { r = s.request({ ':path': u.pathname + (cold ? `?cold=${cold}-${id}-${n}` : u.search), range: `bytes=${a}-${b - 1}` }); } catch (x) { return end(x.code || x.message); }
    alive(); r.on('response', h => { head = now(); const st = h[':status'], hit = h['cf-cache-status'] || h['x-cache'] || (h.age > 0 ? 'age > 0' : null); if (hit) out.cache[hit] = (out.cache[hit] || 0) + 1; if (st !== 206) return end(`HTTP ${st}`); if (h['content-range'] !== `bytes ${a}-${b - 1}/${size}`) end('another range or another file'); });
    r.on('data', d => { alive(); got += d.length; out.bytes += d.length; if (kbps) { next = Math.max(next, now()) + d.length * 8 / kbps; r.pause(); setTimeout(() => r.resume(), next - now()); } });
    r.on('error', x => end(x.code || x.message)); r.on('end', () => end(got === b - a ? null : 'too short')); r.on('close', () => end('closed early')); });
  try { s = await connect(); s.on('error', () => {}); } catch (x) { fail(`connection: ${x.code || x.message}`); return out; }
  let n = 0; for (const [i, list] of steps.entries()) { const t = i ? now() : t0, left = [...list], before = Object.values(out.failed).reduce((a, b) => a + b, 0); await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let r; (r = left.shift());) await get(r[0], r[1], n++); }));
    if (Object.values(out.failed).reduce((a, b) => a + b, 0) === before) { if (i) out.views.push(now() - t); else out.first = now() - t; } if (i < steps.length - 1) await sleep(pause * (.5 + (id * 7 + i * 3) % 10 / 10)); }
  s.close(); return out;
}
if (!isMainThread) { parentPort.once('message', async ids => { const all = await Promise.all(ids.map(async id => { await sleep(id % 20 * 50); return client({ ...workerData, kbps: id < workerData.slow ? workerData.slowKbps : 0 }, id); })); parentPort.postMessage(all); }); }

// ---------- the server's own load, if it runs on this PC (Linux): its process and those it started
const table = () => { const v = new Map(); for (const p of fs.readdirSync('/proc')) if (/^\d+$/.test(p)) try { const s = fs.readFileSync(`/proc/${p}/stat`, 'latin1'), f = s.slice(s.lastIndexOf(')') + 2).split(' '); v.set(+p, { up: +f[1], cpu: +f[11] + +f[12], rss: +f[21] * 4096 }); } catch { /* gone meanwhile */ } return v; };
function load(pid) { const v = table(), mine = new Set([pid]); for (let n = 0; n !== mine.size;) { n = mine.size; for (const [p, x] of v) if (mine.has(x.up)) mine.add(p); } let cpu = 0, rss = 0; for (const p of mine) { cpu += v.get(p)?.cpu || 0; rss += v.get(p)?.rss || 0; } return { cpu: cpu / 100, rss }; }

async function main() {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { url: { type: 'string' }, mine: { type: 'boolean' }, clients: { type: 'string', multiple: true }, split: { type: 'boolean' }, cold: { type: 'boolean' }, slow: { type: 'string', default: '0' }, 'slow-kbps': { type: 'string', default: '1000' }, pause: { type: 'string', default: '1000' }, pid: { type: 'string' }, threads: { type: 'string', default: '2' }, insecure: { type: 'boolean' } } });
  const list = [...(o.clients || []), ...positionals].flatMap(x => x.split(',')).map(Number), clients = list.length ? list : [1, 5, 10, 25, 50], stop = t => { console.error(t); process.exit(1); };
  if (clients.some(n => !Number.isInteger(n) || n < 1)) stop('--clients: whole numbers from 1'); if (o.url && !/^https:/.test(o.url)) stop('--url: https only, HTTP/2 needs it');
  if (o.url && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(o.url).hostname) && !o.mine) stop('This puts load on the server. If it is yours, or its owner agreed, add --mine');
  const file = fileURLToPath(new URL('./.local/ranges.json', import.meta.url)), here = fileURLToPath(new URL('..', import.meta.url)); const real = fs.statSync(fileURLToPath(new URL('../viewer/demo-srp.bin', import.meta.url)), { throwIfNoEntry: false })?.size;
  if (!fs.existsSync(file) || (real && JSON.parse(fs.readFileSync(file, 'utf8')).size !== real)) { const r = spawnSync(process.execPath, [here + 'scripts/py.mjs', 'bench/ranges.py', file], { cwd: here, stdio: ['ignore', 2, 2] }); if (r.status) stop('bench/ranges.py failed'); }
  const T = JSON.parse(fs.readFileSync(file, 'utf8')), steps = T.steps.map(s => o.split ? s.wanted : s.sent); let url = o.url, pid = +o.pid || 0, own = null;
  if (!url) { own = spawn(process.execPath, [fileURLToPath(new URL('./h2.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'] }); const port = await new Promise((ok, no) => { own.stdout.once('data', d => ok(String(d).split('\n')[0])); own.once('exit', () => no(new Error('bench/h2.mjs did not start'))); }); url = `https://localhost:${port}/demo-srp.bin`; pid = own.pid; }
  const local = pid && process.platform === 'linux'; let commit = '?'; try { commit = execFileSync('git', ['describe', '--always', '--dirty', '--exclude=*'], { cwd: here, encoding: 'utf8' }).trim(); } catch { /* no git */ }
  const rows = [], bad = [], seen = {};
  try { for (const n of clients) { const threads = Math.min(+o.threads, n), c0 = process.cpuUsage(), l0 = local && load(pid), t = now(); let rss = 0; const watch = local && setInterval(() => { rss = Math.max(rss, load(pid).rss); }, 250);
      const data = { url, steps, size: T.size, cold: o.cold ? `${Date.now()}-${n}` : '', slow: Math.min(+o.slow, n), slowKbps: +o['slow-kbps'], pause: +o.pause, insecure: !!(own || o.insecure) };
      const all = (await Promise.all(Array.from({ length: threads }, (_, k) => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: data }); w.once('message', v => { ok(v); w.terminate(); }); w.once('error', no); w.postMessage(Array.from({ length: n }, (_, i) => i).filter(i => i % threads === k)); })))).flat();
      const s = (now() - t) / 1e3, l1 = local && load(pid), cu = process.cpuUsage(c0); clearInterval(watch); const fast = all.filter(c => !c.slow), of = f => fast.flatMap(f).filter(x => x !== null).sort((a, b) => a - b), head = of(c => c.req.map(r => r[0])), whole = of(c => c.req.map(r => r[1])), first = of(c => [c.first]), views = of(c => c.views), sum = {};
      for (const c of all) { for (const [k, v] of Object.entries(c.failed)) sum[k] = (sum[k] || 0) + v; for (const [k, v] of Object.entries(c.cache)) seen[k] = (seen[k] || 0) + v; }
      const failed = Object.values(sum).reduce((a, b) => a + b, 0), reqs = all.reduce((a, c) => a + c.req.length, 0) + failed, bytes = all.reduce((a, c) => a + c.bytes, 0), f = (v, q) => { const x = pick(v, q); return Number.isNaN(x) ? '—' : x.toFixed(x < 10 ? 1 : 0); }, gen = (cu.user + cu.system) / 1e6 / s;
      if (failed) bad.push(`${n}人：${Object.entries(sum).map(([k, v]) => `${k} ×${v}`).join('、')}`); if (gen > .8 * threads) bad.push(`${n}人：測る側のCPUが${gen.toFixed(1)}コア分で、${threads}スレッドの限界に近い。遅さはサーバーのものとは限らない（--threads を増やすか、測る側のPCを分ける）`);
      rows.push(`| ${n} | ${f(first, .5)} / ${f(first, .95)} | ${f(views, .5)} / ${f(views, .95)} | ${f(head, .5)} / ${f(head, .95)} | ${f(whole, .5)} / ${f(whole, .95)} | ${reqs} | ${(bytes / 1e6).toFixed(0)} | ${(100 * failed / reqs).toFixed(1)}% | ${(bytes * 8 / 1e6 / s).toFixed(0)} | ${local ? `${(100 * (l1.cpu - l0.cpu) / s).toFixed(0)}% / ${(rss / 1e6).toFixed(0)} MB` : '—'} |`); console.error(`${n} clients: ${s.toFixed(1)} s`); }
  } finally { own?.kill(); }
  console.log([`条件：${own ? 'bench/h2.mjs（このPCの中）' : new URL(url).origin}、HTTP/2、${o.split ? '範囲をまとめない' : 'まとめた範囲'}、${o.cold ? 'キャッシュを避ける（毎回違うURL）' : '同じURL'}、視点の間の休み 約${o.pause} ms、${+o.slow ? `うち${o.slow}人は${o['slow-kbps']} kbps（時間の列には含めない）、` : ''}測る側 ${os.cpus()[0]?.model.trim() || '?'} ${os.cpus().length}スレッド、Node ${process.version}、commit ${commit}`, '',
    '| 同時の人数 | 最初の視点 ms | 次の視点 ms | 応答の始まり ms | 応答の終わり ms | リクエスト | MB | 失敗 | 送信 Mbps | サーバーのCPU / メモリ |', '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |', ...rows, '', '時間は 中央値 / 95%点。CPUは1コアを100%とする。', ...(Object.keys(seen).length ? [`キャッシュのヘッダー：${Object.entries(seen).map(([k, v]) => `${k} ×${v}`).join('、')}`] : []), ...bad.map(b => `注意：${b}`)].join('\n'));
}
if (isMainThread) await main();
