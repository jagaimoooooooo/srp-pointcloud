// decodePoint (one point) must give the same bytes as decodeAttributes (all points of the node). usage: node test/point.mjs file.srp
import zlib from 'zlib'; import * as F from '../lib/core/format.mjs'; import { open } from '../lib/node/tools.mjs';
const inflate = b => zlib.inflateRawSync(b); let points = 0, bad = 0;
for (const { f, h, K, nodes, use } of await open(process.argv[2])) { use(); for (const nd of nodes) { if (!nd.n) continue;
  const { pos, rgba } = K.decode(nd.seg.map((o, s) => f.subarray(o, o + nd.segLen[s])), nd.count, nd), style = [f.subarray(nd.class, nd.class + nd.classLen), f.subarray(nd.style, nd.style + nd.styleLen)], cold = f.subarray(nd.cold, nd.cold + nd.coldLen), A = await F.decodeAttributes(h, K, nd, pos, style, cold, inflate, rgba);
  for (const i of new Set([0, nd.n - 1, nd.n >> 1, Math.floor(nd.n * .37)])) { const P = await F.decodePoint(h, K, nd, pos, style, cold, inflate, i, rgba); points++; if (Object.keys(A).sort().join() !== Object.keys(P).sort().join() || Object.keys(A).some(k => { const w = A[k].length / nd.n; return P[k].length !== w || P[k].some((v, q) => v !== A[k][i * w + q]); })) bad++; } } }
console.log(`${points} single points, ${bad} differ`); process.exitCode = points && !bad ? 0 : 1;
