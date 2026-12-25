// Where the page gets its code and data when it runs from serve.mjs. build_page.mjs puts another file in its place
import * as F2 from '/lib/core/format.mjs'; import { patch } from '../reader.mjs';
const F3 = await import(URL.createObjectURL(new Blob([patch(await (await fetch('/lib/core/format.mjs')).text())], { type: 'text/javascript' }))), VIEWS = await (await fetch('../views.json')).json(), LIB = ['/lib/core/format.mjs', '/lib/core/codec.wasm'];
const range = async (name, a, n) => { const r = await fetch('/data/' + name, { headers: { Range: `bytes=${a}-${a + n - 1}` } }); if (r.status !== 206) throw new Error(`${name}: HTTP ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
export { F2, F3, VIEWS, LIB, range };
