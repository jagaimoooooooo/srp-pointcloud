#!/usr/bin/env node
// The converter as WebAssembly on the command line, where no program for the system exists: node convert-node.mjs a.laz out.srp. Same arguments as srp-convert
import fs from 'fs'; import os from 'os'; import path from 'path'; import { Worker } from 'worker_threads'; import { run } from './crew.mjs'; import { temp } from './temp.mjs';
const here = f => new URL(f, import.meta.url), args = process.argv.slice(2), plain = args.filter(a => !a.startsWith('--')), out = plain.length > 1 ? path.resolve(plain.pop()) : null, files = {}, inputs = [];
const n = Number(args.find(a => a.startsWith('--threads='))?.slice(10) ?? Math.min(8, os.availableParallelism())), inside = p => { const real = path.resolve(p), k = '/in/' + inputs.push(real) + '/' + path.basename(p); files[k] = real; return k; };
if (!Number.isInteger(n) || n < 1) { console.error('error: --threads: not a usable value'); process.exit(1); }
const list = plain.map(a => { const [, name = '', rest] = a.match(/^([^/\\=]+=(?=.))?(.*)$/s); return name + rest.split(',').map(inside).join(','); });
// the module writes the output directly (srp-convert writes beside it and renames), so what is there is checked first (#74): the same file also by another name or a hard link, and a LAS or LAZ file
const same = p => { try { const s = fs.statSync(p, { bigint: true }); return `${s.dev}:${s.ino}`; } catch { return path.resolve(p); } };
if (out && inputs.some(p => same(p) === same(out))) { console.error('error: the output is also an input'); process.exit(1); }
if (out) { let head = Buffer.alloc(0); try { const f = fs.openSync(out, 'r'); head = Buffer.alloc(4); head = head.subarray(0, fs.readSync(f, head, 0, 4, 0)); fs.closeSync(f); } catch { /* not there yet */ } if (head.toString('latin1') === 'LASF') { console.error(`error: ${out}: there is a LAS or LAZ file of this name. The last name is the output: give it another one, e.g. city.srp`); process.exit(1); } }
if (out) files['/out'] = out;
const dir = out && fs.mkdtempSync(out + '.tmp-'), clean = () => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); };
if (dir) for (const t of temp(n)) fs.writeFileSync(files['/tmp/' + t] = path.join(dir, t), '');
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { clean(); process.exit(1); });
try {
  const module = await WebAssembly.compile(fs.readFileSync(here('srp-convert.wasm')));
  const workers = Array.from({ length: n }, () => { const w = new Worker(here('worker.mjs')); return { post: m => w.postMessage(m), listen(f) { w.on('message', f); w.on('error', e => f({ error: e.message })); } }; });
  const r = await run(workers, { module, files, args: [...list, ...(out ? ['/out'] : []), ...args.filter(a => a.startsWith('--') && !a.startsWith('--threads=')), '--threads=' + n] }, console.log);
  if (process.env.SRP_MEMORY) console.log('wasm memory, MB: ' + r.memory.map(b => Math.round(b / 2 ** 20)).join(' '));
  clean(); process.exit(0);
} catch (e) { console.error('error: ' + e.message); clean(); process.exit(1); }
