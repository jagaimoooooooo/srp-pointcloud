// The converter in a browser: srpConvert([File, ...], { log }) -> File (in the private folder of the page, OPFS)
import { run } from './crew.mjs'; import { temp } from './temp.mjs';
/** Can several Workers have one OPFS file open? If not (then mode is ignored, and a second handle is refused), one core does all the work */
export async function canShare(dir) {
  const f = await dir.getFileHandle('probe', { create: true }), url = URL.createObjectURL(new Blob(['onmessage = async ({ data: f }) => { const open = []; try { for (let i = 0; i < 2; i++) open.push(await f.createSyncAccessHandle({ mode: "readwrite-unsafe" })); } catch { } open.forEach(h => h.close()); postMessage(open.length === 2); }'], { type: 'text/javascript' })), w = new Worker(url);
  try { return await new Promise((ok, no) => { w.onmessage = e => ok(e.data); w.onerror = no; w.postMessage(f); }); } finally { w.terminate(); URL.revokeObjectURL(url); }
}
/** options: args like on the command line, e.g. ['--no-overlap']; cores; name of the output; log(line) */
export async function srpConvert(inputs, { args = [], cores = Math.min(8, navigator.hardwareConcurrency || 1), name = 'out.srp', log, wasm = new URL('srp-convert.wasm', import.meta.url) } = {}) {
  const root = await navigator.storage.getDirectory(), id = 'srp-' + crypto.randomUUID(), dir = await root.getDirectoryHandle(id, { create: true }), files = {}, workers = [];
  const list = inputs.map((f, i) => { const k = '/in/' + i + '/' + f.name.replace(/[,=]/g, '_'); files[k] = f; return k; });
  try {
    const n = await canShare(dir) ? cores : 1; for (const t of temp(n)) files['/tmp/' + t] = await dir.getFileHandle(t, { create: true });
    files['/out'] = await root.getFileHandle(name, { create: true });
    const module = await WebAssembly.compile(await (await fetch(wasm)).arrayBuffer());
    for (let i = 0; i < n; i++) workers.push(new Worker(new URL('worker.mjs', import.meta.url), { type: 'module' }));
    const r = await run(workers.map(w => ({ post: m => w.postMessage(m), listen(f) { w.onmessage = e => f(e.data); w.onerror = e => f({ error: e.message || 'a Worker did not start' }); } })), { module, files, args: [list.join(','), '/out', ...args, '--threads=' + n] }, log);
    workers.forEach(w => w.terminate()); return { file: await files['/out'].getFile(), cores: n, ...r };
  } catch (e) { workers.forEach(w => w.terminate()); if (files['/out'] && !(await files['/out'].getFile()).size) await root.removeEntry(name).catch(() => { }); throw e; // no empty file stays behind
  } finally { workers.forEach(w => w.terminate()); for (let i = 0; i < 20; i++) try { await root.removeEntry(id, { recursive: true }); break; } catch { await new Promise(ok => setTimeout(ok, 50)); } } // the handles of a stopped Worker close a little later
}
