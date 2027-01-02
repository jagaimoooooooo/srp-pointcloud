#!/usr/bin/env node
// The converter as WebAssembly on the command line, where no program for the system exists: node convert-node.mjs a.laz out.srp. Same arguments as srp-convert
import fs from 'fs'; import os from 'os'; import path from 'path'; import { Worker } from 'worker_threads'; import { run } from './crew.mjs'; import { temp } from './temp.mjs';
const here = f => new URL(f, import.meta.url), args = process.argv.slice(2), plain = args.filter(a => !a.startsWith('--')), out = plain.length > 1 ? path.resolve(plain.pop()) : null, files = {}, inputs = [];
const n = Number(args.find(a => a.startsWith('--threads='))?.slice(10) ?? Math.min(8, os.availableParallelism())), inside = p => { const real = path.resolve(p), k = '/in/' + inputs.push(real) + '/' + path.basename(p); files[k] = real; return k; };
if (!Number.isInteger(n) || n < 1) { console.error('error: --threads: not a usable value'); process.exit(1); }
const list = plain.map(a => { const [, name = '', rest] = a.match(/^([^/\\=]+=(?=.))?(.*)$/s); return name + rest.split(',').map(inside).join(','); });
// the module writes the output directly (srp-convert writes beside it and renames), so what is there is checked first (#74): the same file also by another name or a hard link, and a LAS or LAZ file
// a file number of 0 (some network drives) says nothing: then only the real names are compared
const id = p => { try { const s = fs.statSync(p, { bigint: true }); return s.ino ? `${s.dev}:${s.ino}` : null; } catch { return null; } }, real = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const same = (a, b) => real(a) === real(b) || (id(a) !== null && id(a) === id(b));
if (out && inputs.some(p => same(p, out))) { console.error('error: the output is also an input'); process.exit(1); }
// only a plain file is read: a pipe or a terminal would wait for input
if (out && fs.statSync(out, { throwIfNoEntry: false })?.isFile()) { let head = Buffer.alloc(4), f; try { f = fs.openSync(out, 'r'); head = head.subarray(0, fs.readSync(f, head, 0, 4, 0)); } catch { head = Buffer.alloc(0); /* cannot be read: the conversion says why */ } finally { if (f !== undefined) fs.closeSync(f); } if (head.toString('latin1') === 'LASF') { console.error(`error: ${out}: there is a LAS or LAZ file of this name. The last name is the output: give it another one, e.g. city.srp`); process.exit(1); } }
if (out) files['/out'] = out;
let dir; const open = [], clean = () => { open.splice(0).forEach(f => fs.closeSync(f)); if (dir) fs.rmSync(dir, { recursive: true, force: true }); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { clean(); process.exit(1); });
try {
  if (out) { dir = fs.mkdtempSync(out + '.tmp-'); for (const t of temp(n)) fs.writeFileSync(files['/tmp/' + t] = path.join(dir, t), ''); }
  const module = await WebAssembly.compile(fs.readFileSync(here('srp-convert.wasm')));
  // one open file for every input, not one for every input in every worker: a process may only have so many. The conversion itself reports an input that
  // is not there, and more than 256 of them
  if (inputs.length <= 256) for (const k in files) if (k.startsWith('/in/')) {
    const s = fs.statSync(files[k], { throwIfNoEntry: false }); if (!s) continue;
    if (!s.isFile()) throw new Error(files[k] + ': not a plain file'); // to open a pipe would wait for its other end
    open.push(files[k] = fs.openSync(files[k], 'r'));
  }
  const workers = Array.from({ length: n }, () => { const w = new Worker(here('worker.mjs')); return { post: m => w.postMessage(m), listen(f) { w.on('message', f); w.on('error', e => f({ error: e.message })); } }; });
  const r = await run(workers, { module, files, args: [...list, ...(out ? ['/out'] : []), ...args.filter(a => a.startsWith('--') && !a.startsWith('--threads=')), '--threads=' + n] }, console.log);
  if (process.env.SRP_MEMORY) console.log('wasm memory, MB: ' + r.memory.map(b => Math.round(b / 2 ** 20)).join(' '));
  clean(); process.exit(0);
} catch (e) { console.error('error: ' + e.message); clean(); process.exit(1); }
