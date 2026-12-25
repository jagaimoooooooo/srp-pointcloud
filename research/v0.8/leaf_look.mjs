// one dense node in time order: gap in pulses, planar step (in mm), source. usage: node leaf_look.mjs <repo> file.srp [depth] [count]
const [, , repo, file, dep = '5', cnt = '90'] = process.argv, R = repo.replace(/\\/g, '/'), { open, records } = await import(`file:///${R}/lib/node/tools.mjs`);
const p = (await open(file))[0], RL = p.h.info.recordLength, g = p.h.info.fields.find(f => f.name === 'gps'), P = 1.217e-6;
const nd = p.nodes.filter(q => q.d === +dep && q.n > 4000)[3], { rec } = await records(p, nd), n = nd.n, ix = Array.from({ length: n }, (_, j) => j), t = j => rec.readDoubleLE(j * RL + g.offset), X = j => rec.readInt32LE(j * RL), Y = j => rec.readInt32LE(j * RL + 4), S = j => rec.readUInt16LE(j * RL + 18);
ix.sort((a, b) => t(a) - t(b)); console.log('node', nd.id, 'depth', nd.d, 'points', n, 'scale', p.h.scale);
const out = []; for (let q = 1; q < +cnt; q++) { const a = ix[q - 1], b = ix[q]; out.push(`${((t(b) - t(a)) / P).toFixed(1)}p (${X(b) - X(a)},${Y(b) - Y(a)}) s${S(b)}`); } console.log(out.join('\n'));
// per source: how many points, and the time span
const by = new Map(); for (const j of ix) { const s = S(j); if (!by.has(s)) by.set(s, [0, t(j), 0]); const e = by.get(s); e[0]++; e[2] = t(j); } console.log([...by.entries()].map(([s, [c, a, b]]) => `s${s}: ${c} pts over ${(b - a).toFixed(2)} s`).join(' | '));
