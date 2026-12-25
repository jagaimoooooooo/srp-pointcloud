#!/usr/bin/env node
// The converter as WebAssembly on the command line, where no program for the system exists: node convert-node.mjs a.laz out.srp. Same arguments as srp-convert
import fs from 'fs'; import os from 'os'; import path from 'path'; import { Worker } from 'worker_threads'; import { run } from './crew.mjs'; import { temp } from './temp.mjs';
const here = f => new URL(f, import.meta.url), args = process.argv.slice(2), plain = args.filter(a => !a.startsWith('--')), out = plain.length > 1 ? path.resolve(plain.pop()) : null, files = {}, inputs = [];
const n = Number(args.find(a => a.startsWith('--threads='))?.slice(10) ?? Math.min(8, os.availableParallelism())), inside = p => { const real = path.resolve(p), k = '/in/' + inputs.push(real) + '/' + path.basename(p); files[k] = real; return k; };
if (!Number.isInteger(n) || n < 1) { console.error('error: --threads: not a usable value'); process.exit(1); }
const list = plain.map(a => { const [, name = '', rest] = a.match(/^([^/\\=]+=(?=.))?(.*)$/s); return name + rest.split(',').map(inside).join(','); });
const same = p => { try { return fs.realpathSync(p); } catch { return p; } };
if (out && inputs.some(p => same(p) === same(out))) { console.error('error: the output is also an input'); process.exit(1); }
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
