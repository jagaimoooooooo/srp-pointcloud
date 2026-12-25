// scan period chosen per node (cold header flag 2 and f64), in ms, and the time block size. usage: node lines_of.mjs <repo> file.srp
const [, , repo, file] = process.argv, R = repo.replace(/\\/g, '/'), { open } = await import(`file:///${R}/lib/node/tools.mjs`);
const p = (await open(file))[0], f = p.f, h = new Map(); let N = 0, Nl = 0, tb = 0, tbl = 0, Ntimed = 0;
for (const nd of p.nodes) { if (!nd.n || !nd.coldLen) continue; const b = f.subarray(nd.cold, nd.cold + nd.coldLen); N += nd.n; if (!(b[0] & 1)) continue; Ntimed += nd.n; const len = b.readUInt32LE(4); tb += len; if (b[0] & 2) { const L = b.readDoubleLE(8), ms = +(L * 5.9604644775390625e-8 * 1e3).toFixed(3); h.set(ms, (h.get(ms) || 0) + nd.n); Nl += nd.n; tbl += len; } }
console.log({ points: N, timed: Ntimed, withLine: Nl, timeBlock: +(tb / N).toFixed(4) });
console.log('points by scan period (ms, if the lsb is 2^-24 s):', [...h.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${k}:${v}`).join(' '));
