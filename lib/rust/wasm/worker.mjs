// One core: one instance of the module in a Worker, in browsers and in Node.js. It answers crew.mjs, which hands out the jobs
import { wasi } from './wasi.mjs';
const node = globalThis.process?.versions?.node ? (await import('worker_threads')).parentPort : null, send = (m, move = []) => (node ?? self).postMessage(m, move);
let x;
const mail = b => { const at = x.srp_buffer(b.length); new Uint8Array(x.memory.buffer, at).set(b); }; // first the room: it can move the memory
async function start({ module, args, me, files }) {
  const { opener } = await import(node ? './files-node.mjs' : './files-web.mjs'), open = await opener(files);
  const ask = (of, item, at, n) => { const bytes = new Uint8Array(x.memory.buffer, at, n).slice(); send({ of, item, bytes }, [bytes.buffer]); };
  x = (await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi({ open, memory: () => x.memory, log: (s, bad) => send(bad ? { error: s } : { log: s }) }), srp: { srp_ask: ask } })).exports;
  x._initialize(); mail(new TextEncoder().encode(args.map(a => a + '\0').join(''))); return x.srp_start(me);
}
async function on(m) {
  try { let state; if (m.start) state = await start(m.start); else { if (m.bytes) mail(m.bytes); state = x.srp_answer(m.item ?? -1); } if (state) send({ end: state, memory: x.memory.buffer.byteLength }); } catch (e) { send({ error: String(e?.message ?? e), end: 2 }); }
}
if (node) node.on('message', on); else self.onmessage = e => on(e.data);
send({ ready: true });
