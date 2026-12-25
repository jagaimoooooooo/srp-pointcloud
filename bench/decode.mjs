// speed of the display decoder in Node, one core. usage: node bench/decode.mjs [file.srp]
import { fileURLToPath } from 'url'; import { open } from '../lib/node/tools.mjs';
const [s] = await open(process.argv[2] || fileURLToPath(new URL('../viewer/demo-srp.bin', import.meta.url))), parts = nd => nd.seg.map((o, i) => s.f.subarray(o, o + nd.segLen[i])), n = s.nodes.reduce((a, q) => a + q.n, 0);
const time = f => { let best = 1 / 0; for (let r = 0; r < 4; r++) { const t = performance.now(); for (const nd of s.nodes) f(nd, parts(nd)); best = Math.min(best, performance.now() - t); } return `${(best * 1e6 / n).toFixed(0)} ns per point`; };
console.log(n, 'points'); console.log('all steps at once                 ', time((nd, p) => s.K.decode(p, nd.count, nd)));
console.log('step by step, state handed over   ', time((nd, p) => { let st = null; p.forEach((q, i) => { st = s.K.decode([q], [nd.count[i]], nd, 0, st, i < p.length - 1).state; }); }));
console.log('step by step, always from scratch ', time((nd, p) => p.forEach((_, i) => s.K.decode(p.slice(0, i + 1), nd.count.slice(0, i + 1), nd, i))));
