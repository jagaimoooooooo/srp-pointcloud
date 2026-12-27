// flips bits in the first block of every segment until decode() itself refuses the node, then the other nodes must still decode. usage: node test/damaged.mjs file.srp
import { open } from '../lib/node/tools.mjs';
const [s] = await open(process.argv[2]), seg = nd => nd.seg.map((o, i) => Buffer.from(s.f.subarray(o, o + nd.segLen[i]))), dec = (nd, b = seg(nd)) => Buffer.from(s.K.decode(b, nd.count, nd).pos.buffer);
const nodes = s.nodes.filter(nd => nd.n), good = nodes.map(nd => dec(nd)); let stopped = 0;
for (const nd of nodes) for (let i = 0; i < nd.seg.length && !stopped; i++) for (let at = 24, end = 4 + seg(nd)[i].readUInt32LE(0); at < end && !stopped; at += 1) { const b = seg(nd); b[i][at] ^= 0x10; try { dec(nd, b); } catch (e) { if (e.message === 'damaged node') stopped++; } }
const bad = nodes.filter((nd, i) => !dec(nd).equals(good[i])).length;
console.log(`${stopped} damaged nodes refused, ${bad} good nodes differ`); process.exitCode = stopped && !bad ? 0 : 1;
