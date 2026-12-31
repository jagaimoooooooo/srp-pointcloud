// How a server holds out when many people look at a point cloud at once (#172): every client has an HTTP/2 connection of its own and reads the byte ranges
// that srp-cesium.mjs reads for the opening and the jumps to fixed views (bench/ranges.py writes them down once), with a pause between the views. No browser: nothing is
// decoded or drawn, and all tiles of a view are asked for at once, while CesiumJS waits for a tile before it asks for the finer ones under it.
// Without --url it measures the small server of bench/cesium.py on this PC, which tells about the tool and not about a real host.
//   npm run bench:server -- --url https://my.server/demo-srp.bin --mine --clients 1 5 10 25 50
import http2 from 'node:http2'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import { fileURLToPath } from 'node:url'; import { parseArgs } from 'node:util';
import { spawn, spawnSync, execFileSync } from 'node:child_process'; import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const AT_ONCE = 48, SILENT = 30e3, now = () => performance.now(), sleep = ms => new Promise(ok => setTimeout(ok, ms)); // AT_ONCE: BUSY of srp-cesium.mjs
const pick = (v, q) => v.length ? v[Math.min(v.length - 1, Math.floor(v.length * q))] : NaN;

// ---------- one client
async function client({ url, steps, alone, size, cold, pause, insecure, count }, id, kbps) {
  const u = new URL(url), out = { first: null, views: [], req: [], bytes: 0, failed: {}, again: 0, cache: {}, slow: !!kbps }; let s = null, opening = null, last = 0, next = 0, bad = 0; const t0 = now(), total = new Int32Array(count); // last: the newest byte on this connection. next: when a slow client takes more
  const fail = x => { bad++; out.failed[x] = (out.failed[x] || 0) + 1; };
  // windows as large as those of a browser, or HTTP/2 itself would hold the data back. A slow client has small ones, so that the server feels it
  const connect = () => opening ||= new Promise((ok, no) => { const c = http2.connect(u.origin, { rejectUnauthorized: !insecure, settings: { initialWindowSize: kbps ? 65535 : 6291456 } }), to = setTimeout(() => { c.destroy(); no(new Error('no connection in 30 s')); }, SILENT); c.once('connect', () => { clearTimeout(to); if (!kbps) c.setLocalWindowSize(15728640); ok(s = c); }); c.on('error', x => { clearTimeout(to); no(x); }); }).finally(() => { opening = null; });
  // one request. Answers null, or what went wrong; `lost`: the connection did
  const ask = (a, b, n, head) => new Promise(done => {
    let got = 0, over = false, timer, r = null; const end = (why, lost) => { if (over) return; over = true; clearTimeout(timer); if (why) r?.close(); done(why && { why, lost }); }, wait = () => { timer = setTimeout(() => now() - last < SILENT - 50 ? wait() : end('nothing for 30 s'), Math.max(50, last + SILENT - now())); };
    try { r = s.request({ ':path': u.pathname + (cold ? `${u.search ? `${u.search}&` : '?'}cold=${cold}-${id}-${n}` : u.search), range: `bytes=${a}-${b - 1}` }); } catch (x) { return end(x.code || x.message, true); }
    last = now(); wait(); r.on('response', h => { last = now(); head(last); const st = h[':status'], hit = h['cf-cache-status'] || h['x-cache'] || (h.age > 0 ? 'age > 0' : null); if (hit) out.cache[hit] = (out.cache[hit] || 0) + 1; if (st !== 206) return end(`HTTP ${st}`); if (h['content-range'] !== `bytes ${a}-${b - 1}/${size}`) end('another range or another file'); });
    r.on('data', d => { last = now(); got += d.length; out.bytes += d.length; Atomics.add(total, 0, d.length); if (kbps) { next = Math.max(next, last) + d.length * 8 / kbps; r.pause(); setTimeout(() => r.resume(), next - last); } });
    r.on('error', x => end(x.code || x.message, true)); r.on('end', () => end(got === b - a ? null : 'too short', true)); r.on('close', () => end('closed early', true)); });
  // a lost connection (a server that restarts, or that ends each one after so many requests) is opened again, as a browser does, up to 3 times
  const get = async (a, b, n) => { const t = now(); let head = 0; for (let k = 0; ; k++) { let x; try { if (!s || s.closed || s.destroyed) await connect(); x = await ask(a, b, n, v => { head = v; }); } catch (e) { x = { why: `connection: ${e.code || e.message}`, lost: true }; }
      if (!x) return out.req.push([head - t, now() - t]); if (!x.lost || k === 3) return fail(x.why); out.again++; await sleep(200 * 2 ** k); } };
  let n = 0; for (const [i, list] of steps.entries()) { const t = i ? now() : t0, left = [...list], before = bad; if (!i) for (const r of left.splice(0, alone)) await get(...r, n++);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let r; (r = left.shift());) await get(...r, n++); }));
    if (bad === before) { if (i) out.views.push(now() - t); else out.first = now() - t; } if (i < steps.length - 1) await sleep(pause * (.5 + (id * 7 + i * 3) % 10 / 10)); }
  s?.close(); return out;
}
if (!isMainThread) { parentPort.once('message', async ids => { const all = await Promise.all(ids.map(async id => { await sleep(id % 20 * 50); return client(workerData, id, id < workerData.fast ? 0 : workerData.slowKbps); })); parentPort.postMessage(all); }); }

// ---------- the server's own load, if it runs on this PC (Linux): its process and those it started
const HZ = 100, stat = p => { try { const s = fs.readFileSync(`/proc/${p}/stat`, 'latin1'), f = s.slice(s.lastIndexOf(')') + 2).split(' '); return { up: +f[1], cpu: (+f[11] + +f[12]) / HZ }; } catch { return null; /* gone meanwhile */ } }, rss = p => { try { return +(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${p}/status`, 'latin1'))?.[1] || 0) * 1024; } catch { return 0; } };
function load(pid) { const v = new Map(fs.readdirSync('/proc').filter(p => /^\d+$/.test(p)).map(p => [+p, stat(p)]).filter(x => x[1])), mine = new Set([pid]); for (let n = 0; n !== mine.size;) { n = mine.size; for (const [p, x] of v) if (mine.has(x.up)) mine.add(p); } let cpu = 0, mem = 0; for (const p of mine) { cpu += v.get(p)?.cpu || 0; mem += rss(p); } return { cpu, mem }; }

async function main() {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { url: { type: 'string' }, mine: { type: 'boolean' }, clients: { type: 'string', multiple: true }, split: { type: 'boolean' }, cold: { type: 'boolean' }, slow: { type: 'string', default: '0' }, 'slow-kbps': { type: 'string', default: '1000' }, pause: { type: 'string', default: '1000' }, pid: { type: 'string' }, threads: { type: 'string', default: '2' }, insecure: { type: 'boolean' } } });
  const list = [...(o.clients || []), ...positionals].flatMap(x => x.split(',')).map(Number), clients = list.length ? list : [1, 5, 10, 25, 50], stop = t => { console.error(t); process.exit(1); };
  if (clients.some(n => !Number.isInteger(n) || n < 1)) stop('--clients: whole numbers from 1'); if (o.url && !/^https:/.test(o.url)) stop('--url: https only, HTTP/2 needs it');
  for (const [k, least] of [['threads', 1], ['pause', 0], ['slow', 0], ['slow-kbps', 1]]) if (!/^\d+$/.test(o[k]) || +o[k] < least) stop(`--${k}: a whole number from ${least}`); if (o.pid && !(process.platform === 'linux' && stat(o.pid))) stop('--pid: no such process on this PC (Linux only)');
  if (o.url && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(o.url).hostname) && !o.mine) stop('This puts load on the server. If it is yours, or its owner agreed, add --mine');
  const here = fileURLToPath(new URL('..', import.meta.url)), file = here + 'bench/.local/ranges.json', read = () => JSON.parse(fs.readFileSync(file, 'utf8')), V = here + 'viewer/';
  // written down again when the demo file, the reader or the views are others. On a PC with only ranges.json (copied there), it is taken as it is
  const from = ['index.html', 'cesium/measure.mjs', 'cesium/vendor/lib/cesium/srp-cesium.mjs', 'cesium/vendor/lib/core/format.mjs'].map(f => V + f), whole = [...from, V + 'demo-srp.bin'].every(f => fs.existsSync(f)), by = whole && createHash('sha256').update(from.map(f => fs.readFileSync(f, 'utf8')).join('\0') + fs.statSync(V + 'demo-srp.bin').size).digest('hex');
  if (!fs.existsSync(file) || (whole && read().by !== by)) { const r = spawnSync(process.execPath, [here + 'scripts/py.mjs', 'bench/ranges.py', file], { cwd: here, stdio: ['ignore', 2, 2] }); if (r.status) stop('bench/ranges.py failed'); fs.writeFileSync(file, JSON.stringify({ ...read(), by })); }
  const T = read(), steps = T.steps.map(s => o.split ? s.wanted : s.sent); let url = o.url, pid = +o.pid || 0, own = null;
  if (!url) { own = spawn(process.execPath, [fileURLToPath(new URL('./h2.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'] }); const port = await new Promise((ok, no) => { own.stdout.once('data', d => ok(String(d).split('\n')[0])); own.once('exit', () => no(new Error('bench/h2.mjs did not start'))); }); url = `https://localhost:${port}/demo-srp.bin`; pid = own.pid; }
  const local = pid && process.platform === 'linux'; let commit = '?'; try { commit = execFileSync('git', ['describe', '--always', '--dirty', '--exclude=*'], { cwd: here, encoding: 'utf8' }).trim(); } catch { /* no git */ }
  const rows = [], bad = [], seen = {};
  try { for (const n of clients) { const people = n + +o.slow, threads = Math.min(+o.threads, people), count = new SharedArrayBuffer(4), total = new Int32Array(count), l0 = local && load(pid), t = now(); let mem = 0, at = t, cpu = process.cpuUsage(), peak = 0, busy = 0, full = 0;
      // the load comes in bursts: an average over the pauses would hide a full line or a full CPU on this side
      const watch = setInterval(() => { const x = now(), s = (x - at) / 1e3, c = process.cpuUsage(cpu), b = Atomics.exchange(total, 0, 0); at = x; cpu = process.cpuUsage(); peak = Math.max(peak, b * 8 / 1e6 / s); if (b) { busy++; if ((c.user + c.system) / 1e6 / s > .8 * threads) full++; } if (local) mem = Math.max(mem, load(pid).mem); }, 250);
      const data = { url, steps, alone: T.alone, size: T.size, cold: o.cold ? `${Date.now()}-${n}` : '', fast: n, slowKbps: +o['slow-kbps'], pause: +o.pause, insecure: !!(own || o.insecure), count };
      const all = (await Promise.all(Array.from({ length: threads }, (_, k) => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: data }); w.once('message', v => { ok(v); w.terminate(); }); w.once('error', no); w.postMessage(Array.from({ length: people }, (_, i) => i).filter(i => i % threads === k)); })))).flat();
      const s = (now() - t) / 1e3, l1 = local && load(pid); clearInterval(watch); const fast = all.filter(c => !c.slow), of = f => fast.flatMap(f).filter(x => x !== null).sort((a, b) => a - b), head = of(c => c.req.map(r => r[0])), whole = of(c => c.req.map(r => r[1])), first = of(c => [c.first]), views = of(c => c.views), why = {};
      for (const c of all) { for (const [k, v] of Object.entries(c.failed)) why[k] = (why[k] || 0) + v; for (const [k, v] of Object.entries(c.cache)) seen[k] = (seen[k] || 0) + v; }
      const add = f => all.reduce((a, c) => a + f(c), 0), failed = Object.values(why).reduce((a, b) => a + b, 0), reqs = add(c => c.req.length) + failed, again = add(c => c.again), f = (v, q) => { const x = pick(v, q); return Number.isNaN(x) ? '—' : x.toFixed(x < 10 ? 1 : 0); }, two = v => `${f(v, .5)} / ${f(v, .95)}`;
      if (failed) bad.push(`${n}人：${Object.entries(why).map(([k, v]) => `${k} ×${v}`).join('、')}`); if (again) bad.push(`${n}人：切れた接続で、${again}回頼み直した`); if (busy && full / busy > .2) bad.push(`${n}人：データを受け取っていた間の${(100 * full / busy).toFixed(0)}%で、測る側のCPUが${threads}スレッドの限界に近かった。遅さはサーバーのものとは限らない（--threads を増やすか、測る側のPCを分ける）`);
      rows.push(`| ${n} | ${two(first)} | ${two(views)} | ${two(head)} | ${two(whole)} | ${reqs} | ${(add(c => c.bytes) / 1e6).toFixed(0)} | ${(100 * failed / reqs).toFixed(1)}% | ${peak.toFixed(0)} | ${local ? `${(100 * (l1.cpu - l0.cpu) / s).toFixed(0)}% / ${(mem / 1e6).toFixed(0)} MB` : '—'} |`); console.error(`${n} clients: ${s.toFixed(1)} s`); }
  } finally { own?.kill(); }
  console.log([`条件：${own ? 'bench/h2.mjs（このPCの中）' : new URL(url).origin}、HTTP/2、${o.split ? '範囲をまとめない' : 'まとめた範囲'}、${o.cold ? 'キャッシュを避ける（毎回違うURL）' : '同じURL'}、視点 ${steps.length}つ、間の休み 約${+o.pause} ms、${+o.slow ? `ほかに${o['slow-kbps']} kbpsの人が${o.slow}人（時間の列には含めない）、` : ''}測る側 ${os.cpus()[0]?.model.trim() || '?'} ${os.cpus().length}スレッド、Node ${process.version}、commit ${commit}`, '',
    '| 同時の人数 | 最初の視点 ms | 次の視点 ms | 応答の始まり ms | 応答の終わり ms | リクエスト | MB | 失敗 | 受信 Mbps（最大） | サーバーのCPU / メモリ |', '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |', ...rows, '', '時間は 中央値 / 95%点。受信は約0.25秒ごとの最大。CPUは休みも含む平均で、1コアを100%とする。', ...(Object.keys(seen).length ? [`キャッシュのヘッダー：${Object.entries(seen).map(([k, v]) => `${k} ×${v}`).join('、')}`] : []), ...bad.map(b => `注意：${b}`)].join('\n'));
}
if (isMainThread) await main();
