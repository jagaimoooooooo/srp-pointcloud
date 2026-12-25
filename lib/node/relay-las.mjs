// plain LAS and LAZ files in the relay. Nothing in them says where a point lies, so the file has to be read once. Until that is done the viewer gets
// a few points from places all over the file (preview), then every nth point (sample), then the finished octree out of memory (live). The .srp file
// that convert.mjs writes meanwhile is kept in the cache folder and serves everybody after that
import fs from 'fs'; import os from 'os'; import path from 'path'; import crypto from 'crypto'; import { fork } from 'child_process'; import { lazChunks } from './prepare.mjs';
const SHOW = 200000, GRACE = 30000, sha = (...v) => crypto.createHash('sha1').update(v.join('\n')).digest('hex').slice(0, 16), rows = list => Buffer.from(Int32Array.from(list.flat()).buffer);
export const cacheHome = () => path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'srp-relay');
const cachedPath = (S, C) => path.join(C.cacheDir, `${sha(S.path)}-${sha(S.tag, S.size, C.codec)}.srp`);
export async function useCached(S, C) { const p = cachedPath(S, C); if (!fs.existsSync(p)) return false; try { S.file = await C.openFile(S.id, p); S.stage = 'file'; return true; } catch { return false; } }

let turn = Promise.resolve(); // one conversion at a time: each takes all cores and a lot of memory
export function begin(S, C) { return S.begun ||= (async () => { S.stage = 'reading'; const first = await preview(S, C); if (first) await show(S, C, 'preview', first); await new Promise(ok => { S.seen = ok; if (first) ok(); turn = turn.then(() => convert(S, C)).catch(e => { console.error(S.id, e.message); S.note = e.message; S.failed = true; }).finally(ok); }); if (!S.view && !S.file) throw new Error(S.note); })().catch(e => { S.begun = null; S.note = e.message; throw e; }); }

// a stage is a source of its own, with one address per stage, so that nodes of different stages are never mixed up
async function show(S, C, stage, { nodes, list, get, min, max, spacing, color }) {
  const side = Math.max(...max.map((v, a) => v - min[a])) + 1, V = { id: `${S.id}:${stage}`, kind: 'stage', hidden: true, path: S.path, tag: S.tag + stage, size: S.size, points: S.points, pf: S.pf, RL: S.RL, scale: S.scale, offset: S.offset, wkt: S.wkt, min, max, root: min, side: list ? 2 ** list.R : side, spacing, color, nodes, pages: new Map([['root', 0]]), page: async k => k === 'root' ? list ? list.rows : rows([...nodes].map(([q, n]) => [...q.split('-').map(Number), n.pointCount])) : null, records: get };
  await C.warm(V); const old = S.view; C.sources.set(V.id, V); S.view = V; S.stage = stage; S.seen?.(); if (old) C.retire(old, GRACE); }
const single = (S, rec, min, max, color) => { const n = rec.length / S.RL, area = Math.max(1, max[0] - min[0]) * Math.max(1, max[1] - min[1]); return { nodes: new Map([['0-0-0-0', { pointCount: n }]]), get: async () => rec, min, max, spacing: Math.sqrt(area / n), color }; };

async function preview(S, C) { const { points: N, RL } = S, far = !!S.url, start = S.H.pointDataOffset; let parts; const some = (list, n) => list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i + .5) * list.length / n)]);
  if (!S.packed) { const n = Math.min(far ? 128 : 5000, Math.ceil(N / 40)), len = Math.min(Math.ceil(SHOW / n), Math.floor(N / n)); parts = await Promise.all(Array.from({ length: n }, (_, i) => { const at = start + RL * Math.floor((i + .5) * (N - len) / Math.max(1, n)); return S.read(at, at + len * RL); })); }
  else { const all = await lazChunks(S.head, S.H, S.size, (a, n) => S.read(a, a + n)); if (!all) return null; const layered = S.pf > 5, list = some(all, layered ? far ? 24 : 96 : far ? 96 : 256), k = Math.ceil(SHOW / list.length); // layered chunks can only be unpacked from complete data
    parts = await Promise.all(list.map(async ([n, at, len]) => { const m = Math.min(n, k), data = await S.read(at, at + (layered ? len : Math.min(len, Math.ceil(m * RL * 1.2) + 4096))); return C.work({ job: 'first', data, n: m, pf: S.pf, RL }, -1); })); }
  const rec = Buffer.concat(parts), lo = [1 / 0, 1 / 0, 1 / 0], hi = [-1 / 0, -1 / 0, -1 / 0]; for (let o = 0; o < rec.length; o += RL) for (let a = 0; a < 3; a++) { const v = rec.readInt32LE(o + 4 * a); if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  const sane = lo.every((v, a) => v >= S.min[a] - 1 && hi[a] <= S.max[a] + 1); return single(S, rec, sane ? S.min : lo, sane ? S.max : hi); } // some files carry a wrong bounding box

const need = S => S.points * (S.RL + 110); // measured: 118 to 145 bytes per point in all, for records of 34 bytes
async function fetchAll(S, to) { const f = await fs.promises.open(to, 'w'), STEP = 8e6; try { let at = 0; await Promise.all(Array.from({ length: 4 }, async () => { while (at < S.size) { const a = at, b = Math.min(S.size, a + STEP); at = b; await f.write(await S.read(a, b), 0, b - a, a); } })); } finally { await f.close(); } }
async function convert(S, C) { if (need(S) > (process.availableMemory?.() ?? os.freemem())) throw new Error(`converting needs about ${(need(S) / 1e9).toFixed(1)} GB of free memory`); fs.mkdirSync(C.cacheDir, { recursive: true }); const out = cachedPath(S, C), part = `${out}.${process.pid}.part`, local = S.url ? `${out}.${process.pid}${S.packed ? '.laz' : '.las'}` : S.path;
  let child = null; const waiting = new Map(); let ids = 0; const drop = e => { for (const [, no] of waiting.values()) no(e); waiting.clear(); }, clean = () => { for (const p of [part, S.url && local]) if (p) fs.rmSync(p, { force: true }); }; C.atExit(() => { child?.kill(); clean(); });
  try { if (S.url) await fetchAll(S, local); let shown = Promise.resolve();
    child = fork(new URL('convert.mjs', import.meta.url), ['--live', '--no-overlap', `--threads=${C.threads}`, local, part], { execArgv: ['--max-old-space-size=6000'], serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); let err = ''; child.stderr.on('data', b => { err = (err + b).slice(-4000); });
    const proc = child, get = key => new Promise((ok, no) => { if (!proc.connected) return no(new Error('this stage is over')); const id = ++ids; waiting.set(id, [ok, no]); proc.send({ id, key }); });
    await new Promise((ok, no) => { child.on('message', m => { if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.rec ? w?.[0](m.rec) : w?.[1](new Error('no such node')); }
        else if (m.stage === 'sample') { if (S.packed) shown = shown.then(() => show(S, C, 'sample', single(S, m.rec, m.min, m.max, m.color))); }
        else if (m.stage === 'live') shown = shown.then(() => { const r = m.rows, nodes = new Map(); for (let i = 0; i < r.length; i += 5) nodes.set(r.subarray(i, i + 4).join('-'), { pointCount: r[i + 4] }); return show(S, C, 'live', { nodes, list: { rows: Buffer.from(r.buffer, r.byteOffset, r.byteLength), R: m.R }, get, min: m.min, max: m.max, spacing: m.spacing, color: m.color }); });
        else if (m.stage === 'done') ok(); shown.catch(no); });
      child.on('error', no); child.on('exit', c => { drop(new Error('this stage is over')); no(new Error(/Error: (.*)/.exec(err)?.[1] || `the conversion ended with ${c}`)); }); });
    await shown; fs.renameSync(part, out); for (const f of fs.readdirSync(C.cacheDir)) if (f.startsWith(sha(S.path) + '-') && f.endsWith('.srp') && path.join(C.cacheDir, f) !== out) fs.rmSync(path.join(C.cacheDir, f), { force: true });
    if (!await useCached(S, C)) throw new Error('the converted file cannot be read'); const c = child; child = null; C.retire(S.view, GRACE); S.view = null; setTimeout(() => { c.kill(); }, GRACE).unref(); C.atExit(() => c.kill());
  } catch (e) { child?.kill(); if (S.stage === 'live') { C.retire(S.view, 0); S.view = null; S.stage = 'failed'; } throw e; } finally { clean(); } }
export const state = S => ({ stage: S.stage, ...(S.file ? { file: S.id } : S.view ? { relay: S.view.id } : {}), points: S.points, final: !!(S.file || S.failed), ...(S.note ? { note: S.note.replaceAll(S.path, 'the file').replace(/(?:[A-Za-z]:)?[\\/][^\s:]*[\\/][^\s:]*/g, 'the file') } : {}) });
