// segment statistics of an SRP file: how many points sit in the first segment of a node (no earlier points to predict from)
import { open } from '../../lib/node/tools.mjs';
const [s] = await open(process.argv[2]); let n = 0, first = 0, segs = 0, bytesFirst = 0, bytesAll = 0; const hist = new Map();
for (const nd of s.nodes) { n += nd.n; first += nd.count[0] || 0; segs += nd.count.length; bytesFirst += nd.segLen[0] || 0; bytesAll += nd.segLen.reduce((a, b) => a + b, 0); const k = nd.count.length; hist.set(k, (hist.get(k) || 0) + 1); }
console.log({ points: n, nodes: s.nodes.length, segments: segs, firstSegmentShare: +(first / n).toFixed(4), firstSegmentBytesPerPoint: +(bytesFirst / first).toFixed(3), laterBytesPerPoint: +((bytesAll - bytesFirst) / (n - first)).toFixed(3), segmentsPerNode: Object.fromEntries([...hist].sort((a, b) => a[0] - b[0])) });
