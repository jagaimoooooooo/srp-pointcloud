// finer decode timing: node dist/exp/bench.mjs file.srp [reps]. Display decode (as bench/decode.mjs "all steps at once"), block A alone, style alone
import os from 'os'; import { open } from '../../lib/node/tools.mjs'; import { MODEL } from '../../lib/core/format.mjs';
try { os.setPriority(os.constants.priority.PRIORITY_HIGH); } catch { }
const [s] = await open(process.argv[2]), reps = +(process.argv[3] || 9), K = s.K, X = K.X, parts = nd => nd.seg.map((o, i) => s.f.subarray(o, o + nd.segLen[i])), n = s.nodes.reduce((a, q) => a + q.n, 0);
const pre = s.nodes.map(nd => ({ nd, p: parts(nd) })), T = Math.ceil(((X.__heap_base.value + 15 & ~15) + MODEL) / 16) * 16; // where setModel put the display tables
// block A only: same memory plan as K.decode
const onlyA = (nd, seg) => { const count = nd.count, S = seg.length, all = count.reduce((a, b) => a + b, 0), big = Math.max(...seg.map(p => p.length)), most = Math.max(...count); let [i, M, M2, g, P] = K.plan(K.start, big + 8, 4 * all, 4 * all, 4 * all + 32, 4 * most), q = 0; seg.forEach((b, j) => { const m = count[j]; K.u8(i, b.length).set(b); X.decA(nd.cub, q, m, i + 4, T, M, g, P); if (j < S - 1) { X.mergeKeys(q, M, m, P, M2); [M, M2] = [M2, M]; } q += m; }); };
const time = f => { const t = []; for (let r = 0; r < reps; r++) { const a = performance.now(); for (const { nd, p } of pre) f(nd, p); t.push(performance.now() - a); } t.sort((a, b) => a - b); return { min: +(t[0] * 1e6 / n).toFixed(1), med: +(t[t.length >> 1] * 1e6 / n).toFixed(1) }; };
const decodeAll = time((nd, p) => K.decode(p, nd.count, nd)), blockA = time(onlyA);
const styleB = pre.map(({ nd }) => ({ nd, b: s.f.subarray(nd.style, nd.style + nd.styleLen), pos: K.decode(parts(nd), nd.count, nd).pos }));
const t = []; for (let r = 0; r < reps; r++) { const a = performance.now(); for (const { nd, b, pos } of styleB) K.style(b, nd.count, nd, pos); t.push(performance.now() - a); } t.sort((a, b) => a - b);
console.log(JSON.stringify({ file: process.argv[2], points: n, display: decodeAll, blockA, style: { min: +(t[0] * 1e6 / n).toFixed(1), med: +(t[t.length >> 1] * 1e6 / n).toFixed(1) } }));
