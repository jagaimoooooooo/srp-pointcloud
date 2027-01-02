#!/usr/bin/env node
// The converter as WebAssembly on the command line, where no program for the system exists: node convert-node.mjs a.laz out.srp. Same arguments as srp-convert, but no append, verify, restore or --dump
import fs from 'fs'; import os from 'os'; import path from 'path'; import { Worker } from 'worker_threads'; import { run } from './crew.mjs'; import { temp } from './temp.mjs'; import { folder, place } from '../../node/place.mjs';
const here = f => new URL(f, import.meta.url), args = process.argv.slice(2), plain = args.filter(a => !a.startsWith('--')), out = plain.length > 1 ? plain.pop() : null, files = {}, inputs = [];
const n = Number(args.find(a => a.startsWith('--threads='))?.slice(10) ?? Math.min(8, os.availableParallelism())), inside = p => { const k = '/in/' + inputs.push(p) + '/' + path.basename(p); files[k] = p; return k; };
if (!Number.isInteger(n) || n < 1) { console.error('error: --threads: not a usable value'); process.exit(1); }
if (['append', 'verify', 'restore'].includes(plain[0])) { console.error(`error: ${plain[0]} needs the program srp-convert, the WebAssembly module only converts`); process.exit(1); }
const list = plain.map(a => { const [, name = '', rest] = a.match(/^([^/\\=]+=(?=.))?(.*)$/s); return name + rest.split(',').map(inside).join(','); });
// the same file also by another name or a hard link (#74)
// a file number of 0 (some network drives) says nothing: then only the real names are compared
const id = p => { try { const s = fs.statSync(p, { bigint: true }); return s.ino ? `${s.dev}:${s.ino}` : null; } catch { return null; } }, real = p => { try { return fs.realpathSync.native(p); } catch { try { return path.join(fs.realpathSync.native(path.dirname(p)), path.basename(p)); } catch { return path.resolve(p); } } };
const same = (a, b) => real(a) === real(b) || (id(a) !== null && id(a) === id(b));
if (out !== null && inputs.some(p => same(p, out))) { console.error('error: the output is also an input'); process.exit(1); }
const open = [], share = (p, how) => { const f = fs.openSync(p, how); open.push(f); return f; }, close = () => open.splice(0).forEach(f => fs.closeSync(f));
// the module knows the files by other names
const named = s => inputs.reduce((s, p, i) => s.replaceAll(`/in/${i + 1}/${path.basename(p)}`, () => p), s.replace(/^\/out: /, () => out + ': '));
const workers = [];
try {
  let dest;
  if (out !== null) {
    dest = place(out, 'LASF', 'there is a LAS or LAZ file of this name. The last name is the output: give it another one, e.g. city.srp'); files['/out'] = dest.file;
    if (!dest.dir) { const s = fs.statSync(out); if (s.isFIFO() || s.isSocket()) throw new Error(out + ': a pipe cannot be the output, the file is not written from front to back'); }
    const dir = dest.dir ?? folder(os.tmpdir());
    // the workers share these only if there are many: each of them would open 4 + 2n files. With a file of its own, a worker on Windows need not wait for the others
    for (const t of temp(n)) { const p = dir + '/' + t; fs.writeFileSync(p, ''); files['/tmp/' + t] = n > 8 ? share(p, 'r+') : p; }
  }
  const module = await WebAssembly.compile(fs.readFileSync(here('srp-convert.wasm')));
  // one open file for every input, not one for every input in every worker: a process may only have so many. The conversion itself refuses more than 256
  if (inputs.length <= 256) inputs.forEach((p, i) => {
    const s = fs.statSync(p, { throwIfNoEntry: false }); if (!s) throw new Error(p + ': no such file');
    if (!s.isFile()) throw new Error(p + ': not a plain file'); // to open a pipe would wait for its other end
    files[`/in/${i + 1}/${path.basename(p)}`] = share(p, 'r');
  });
  const cores = Array.from({ length: n }, () => { const w = new Worker(here('worker.mjs')); workers.push(w); return { post: m => w.postMessage(m), listen(f) { w.on('message', f); w.on('error', e => f({ error: e.message })); } }; });
  const r = await run(cores, { module, files, args: [...list, ...(out !== null ? ['/out'] : []), ...args.filter(a => a.startsWith('--') && !a.startsWith('--threads=')), '--threads=' + n] }, s => console.log(named(s))).catch(e => { throw new Error(named(e.message)); });
  if (process.env.SRP_MEMORY) console.log('wasm memory, MB: ' + r.memory.map(b => Math.round(b / 2 ** 20)).join(' '));
  close(); dest?.keep(); process.exit(0);
} catch (e) { console.error('error: ' + e.message); await Promise.all(workers.map(w => w.terminate())); close(); process.exit(1); } // first nobody opens files any more: with too many open ones the folder could not be removed
