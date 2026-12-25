// splits the cost of the time block (cold path) into its parts: rank tokens, same flag, multiple, rest, fine, raw bits of each.
// usage: node path_split.mjs <repo> in.laz out.srp   (runs the converter in this process with --threads=1)
const [, , repo, inp, out] = process.argv, R = repo.replace(/\\/g, '/'), { NodeCoder } = await import(`file:///${R}/lib/node/node-coder.mjs`);
const G = [['rank', 0, 18], ['same', 18, 20], ['mult', 20, 30], ['rest', 30, 34], ['fine', 34, 40]], hist = new Float64Array(40 * 64), rawB = {}, esc = {}; let N = 0, nodes = 0, firsts = 0;
const grp = c => G.find(([, a, b]) => c >= a && c < b)[0];
const prep = NodeCoder.prototype.prep; NodeCoder.prototype.prep = function (id, nd) { const r = prep.call(this, id, nd), q = this.kept.get(id); if (q.path) { nodes++; N += nd.n; firsts++; const ib = Math.max(1, Math.ceil(Math.log2(nd.n))); for (const v of q.path[0]) { const c = v >> 6, t = v & 63; if (c >= 40) continue; hist[v]++; const g = grp(c); let b = 0; if (t === 63) { esc[g] = (esc[g] || 0) + 1; b = g === 'rank' ? ib : 7 + 32; } else if (g === 'rank') b = t >= 12 ? (t - 12 >> 2) + 1 : 0; else if (g !== 'same') { const k = t >> 1; b = k > 2 ? k - 2 : 0; } rawB[g] = (rawB[g] || 0) + b; } } return r; };
process.argv = [process.argv[0], `${R}/lib/node/convert.mjs`, inp, out, '--threads=1'];
process.on('exit', () => { const tok = {}; for (let c = 0; c < 40; c++) { let s = 0; for (let k = 0; k < 64; k++) s += hist[c * 64 + k]; if (!s) continue; let b = 0; for (let k = 0; k < 64; k++) { const v = hist[c * 64 + k]; if (v) b += v * Math.log2(s / v); } tok[grp(c)] = (tok[grp(c)] || 0) + b; }
  console.log(`timed points ${N} in ${nodes} nodes; first time of each node 64 bits = ${(firsts * 8 / N).toFixed(4)} B/pt`);
  let all = firsts * 64; for (const [g] of G) { const t = tok[g] || 0, r = rawB[g] || 0; all += t + r; console.log(g.padEnd(5), 'tokens', (t / 8 / N).toFixed(4), 'raw', (r / 8 / N).toFixed(4), 'B/pt', esc[g] ? `escapes ${esc[g]}` : ''); }
  console.log('sum', (all / 8 / N).toFixed(4), 'B/pt');
  const same = [hist[18 * 64] + hist[19 * 64], hist[18 * 64 + 1] + hist[19 * 64 + 1]]; console.log('same flag 0/1:', same.map(v => v), 'share same', (same[1] / (same[0] + same[1])).toFixed(3));
  const m = []; for (let c = 20; c < 30; c++) for (let k = 0; k < 64; k++) m[k] = (m[k] || 0) + hist[c * 64 + k]; console.log('mult symbols (m-1 as posTok):', m.map((v, k) => v ? `${k}:${v}` : '').filter(Boolean).slice(0, 20).join(' '));
  const rk = []; for (let c = 0; c < 18; c++) for (let k = 0; k < 64; k++) rk[k] = (rk[k] || 0) + hist[c * 64 + k]; console.log('rank symbols:', rk.map((v, k) => v ? `${k}:${v}` : '').filter(Boolean).slice(0, 24).join(' '));
});
await import(`file:///${R}/lib/node/convert.mjs`);
