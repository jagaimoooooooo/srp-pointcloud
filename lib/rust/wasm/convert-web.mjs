// The converter in a browser: srpConvert([File, ...], { log }) -> File (in the private folder of the page, OPFS)
import { run } from './crew.mjs'; import { temp } from './temp.mjs';
/** Can several Workers have one OPFS file open? If not (then mode is ignored, and a second handle is refused), one core does all the work */
export async function canShare(dir) {
  const f = await dir.getFileHandle('probe', { create: true }), url = URL.createObjectURL(new Blob(['onmessage = async ({ data: f }) => { const open = []; try { for (let i = 0; i < 2; i++) open.push(await f.createSyncAccessHandle({ mode: "readwrite-unsafe" })); } catch { } open.forEach(h => h.close()); postMessage(open.length === 2); }'], { type: 'text/javascript' })), w = new Worker(url);
  try { return await new Promise((ok, no) => { w.onmessage = e => ok(e.data); w.onerror = no; w.postMessage(f); }); } finally { w.terminate(); URL.revokeObjectURL(url); }
}
// the handles of a stopped Worker close a little later: what needs them closed is tried again for a second
async function soon(job) { for (let i = 0; ; i++) try { return await job(); } catch (e) { if (i === 19) throw e; await new Promise(ok => setTimeout(ok, 50)); } }
// job runs while the page has a lock of this name. It is free again when the page is closed or stops. Taken already: other()
const held = (name, job, other) => navigator.locks ? navigator.locks.request(name, { ifAvailable: true }, lock => lock ? job() : other()) : job();
// folders of conversions that did not end, e.g. of a tab that was closed: the lock of their name is free (#287)
async function sweep(root) {
  if (!navigator.locks) return; const old = []; for await (const [k, h] of root.entries()) if (h.kind === 'directory' && /^srp-[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(k)) old.push(k);
  for (const k of old) await held(k, () => soon(() => root.removeEntry(k, { recursive: true })), () => { }).catch(() => { });
}
/** options: args like on the command line, e.g. ['--no-overlap']; cores; name of the output; log(line). Only one conversion at a time can make an output of one name, and the next one of that name makes the File of the one before unreadable. An error has the name of the new file in `kept` if that file could not take the place of an older one */
export async function srpConvert(inputs, options = {}) {
  const { name = 'out.srp' } = options, id = 'srp-' + crypto.randomUUID();
  return held('srp-convert ' + name, () => held(id, () => convert(inputs, options, name, id)), () => { throw new Error(`${name}: another conversion is making it`); });
}
async function convert(inputs, { args = [], cores = Math.min(8, navigator.hardwareConcurrency || 1), log, wasm = new URL('srp-convert.wasm', import.meta.url) }, name, id) {
  cores = Number(cores); if (!Number.isInteger(cores) || cores < 1) throw new Error('cores: not a usable value');
  const files = {}, list = inputs.map((f, i) => { const k = '/in/' + i + '/' + f.name.replace(/[,=]/g, '_'); files[k] = f; return k; }), root = await navigator.storage.getDirectory(); await sweep(root).catch(() => { });
  const dir = await root.getDirectoryHandle(id, { create: true }), workers = [], aside = 'move' in FileSystemFileHandle.prototype; // the output is written in dir and takes its name when it is complete: until then an older one of that name stays. Without move it is written directly
  try {
    // what is wrong with the name is told before the work
    const old = await root.getFileHandle(name).catch(e => { if (e.name !== 'NotFoundError') throw e; });
    if (old && await old.getFile().then(f => f.slice(0, 4).text()).catch(() => '') === 'LASF') throw new Error(`${name}: there is a LAS or LAZ file of this name`);
    const n = await canShare(dir) ? cores : 1; for (const t of temp(n)) files['/tmp/' + t] = await dir.getFileHandle(t, { create: true });
    files['/out'] = await (aside ? dir : root).getFileHandle(aside ? 'output' : name, { create: true });
    const module = await WebAssembly.compile(await (await fetch(wasm)).arrayBuffer());
    for (let i = 0; i < n; i++) workers.push(new Worker(new URL('worker.mjs', import.meta.url), { type: 'module' }));
    const r = await run(workers.map(w => ({ post: m => w.postMessage(m), listen(f) { w.onmessage = e => f(e.data); w.onerror = e => f({ error: e.message || 'a Worker did not start' }); } })), { module, files, args: [list.join(','), '/out', ...args, '--threads=' + n] }, log);
    workers.forEach(w => w.terminate());
    if (aside) await soon(() => files['/out'].move(root, name)).catch(async e => { // somebody has the older one open. The new file may have taken long: it stays under one other name, which the next one replaces
      const kept = name + '.new', why = `${name}: cannot be ${old ? 'replaced' : 'made'} (${e.name})`; try { await soon(() => files['/out'].move(root, kept)); } catch { throw new Error(why); }
      throw Object.assign(new Error(`${why}. The new file is ${kept}`), { kept });
    });
    return { file: await (await root.getFileHandle(name)).getFile(), cores: n, ...r };
  } catch (e) { workers.forEach(w => w.terminate()); if (!aside && files['/out'] && !(await files['/out'].getFile()).size) await soon(() => root.removeEntry(name)).catch(() => { }); throw e; // no empty file stays behind
  } finally { workers.forEach(w => w.terminate()); await soon(() => root.removeEntry(id, { recursive: true })).catch(() => { }); }
}
