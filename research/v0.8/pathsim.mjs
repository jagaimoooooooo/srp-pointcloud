// simulates the time path of codec.c tokPath (rank of the next point in time among unused points near 2x - prev, then the time gap in pulses)
// and a variant: when the rank escapes, try again around the start of the scan line seen last (LASzip-like second sequence), and predict the time from it.
// costs are static entropy per context over all nodes plus raw bits. usage: node pathsim.mjs <repo> file.srp [maxNodes]
const [, , repo, file, lim] = process.argv, R = repo.replace(/\\/g, '/'), { open, records } = await import(`file:///${R}/lib/node/tools.mjs`);
const p = (await open(file))[0], h = p.h, RL = h.info.recordLength, gf = h.info.fields.find(f => f.name === 'gps'), periods = h.info.time.periods, ret = 14;
const width = v => v ? 32 - Math.clz32(v) : 0, w64 = z => z ? Math.floor(Math.log2(z)) + 1 : 0, zig = s => s < 0 ? -2 * s - 1 : 2 * s;
const num = z => z < 12 ? [z, 0] : (() => { const k = width(z) - 1; return [12 + (k - 3) * 4 + (Math.floor(z / 2 ** (k - 2)) & 3), k - 2]; })(), pos = d => { const w = w64(d); return [Math.min(63, w * 2 + (w > 1 ? Math.floor(d / 2 ** (w - 2)) & 1 : 0)), w > 2 ? w - 2 : 0]; };
const far = (dist, per) => { const m = per > 0 ? dist / per : 0; return per <= 0 ? 0 : 1 + (m < 1 ? 0 : m < 2 ? 1 : m < 3 ? 2 : m < 5 ? 3 : m < 8 ? 4 : m < 14 ? 5 : m < 30 ? 6 : m < 80 ? 7 : 8); };
const bitsOf = (() => { const b = new DataView(new ArrayBuffer(8)); return v => { b.setFloat64(0, v); return b.getBigInt64(0); }; })();
class Cost { constructor() { this.h = new Map(); this.raw = 0; } tok(ctx, sym) { const k = ctx + ':' + sym; this.h.set(k, (this.h.get(k) || 0) + 1); } bits(group) { const per = new Map(); for (const [k, v] of this.h) { const c = k.slice(0, k.lastIndexOf(':')); if (!per.has(c)) per.set(c, []); per.get(c).push(v); } const out = {}; for (const [c, vs] of per) { const t = vs.reduce((a, b) => a + b, 0); let b = 0; for (const v of vs) b += v * Math.log2(t / v); const g = group(c); out[g] = (out[g] || 0) + b; } return out; } }
const variants = ['old', 'line'], C = Object.fromEntries(variants.map(v => [v, new Cost()])), raw = Object.fromEntries(variants.map(v => [v, {}])); let N = 0, esc = 0, esc2 = 0;
const addRaw = (v, g, b) => { raw[v][g] = (raw[v][g] || 0) + b; };
const nodes = p.nodes.filter(nd => nd.n > 1 && nd.coldLen).slice(0, +lim || 1e9);
for (const nd of nodes) {
  const cold = p.f.subarray(nd.cold, nd.cold + nd.coldLen); if (!(cold[0] & 1)) continue; const period = cold[1] ? periods[cold[1] - 1] : 0;
  const { rec } = await records(p, nd), n = nd.n, s = h.rootLog2 - nd.d, o = [0, 1, 2].map(a => h.min[a] + [nd.x, nd.y, nd.z][a] * 2 ** s), ax = nd.ax, ia = ax === 0 ? 1 : 0, ib_ = ax === 2 ? 1 : 2;
  const A = new Int32Array(n), B = new Int32Array(n), T = new Float64Array(n), RT = new Uint8Array(n); for (let j = 0; j < n; j++) { const v = [0, 1, 2].map(a => Math.floor((rec.readInt32LE(j * RL + 4 * a) - o[a]) / 2 ** nd.lb)); A[j] = v[ia]; B[j] = v[ib_]; T[j] = rec.readDoubleLE(j * RL + gf.offset); RT[j] = rec[j * RL + ret] & 15; }
  const ord = Array.from({ length: n }, (_, j) => j).sort((a, b) => T[a] - T[b] || RT[a] - RT[b] || a - b); N += n;
  let GS = 3; while (GS < 9 && (1 << 2 * (10 - GS)) * 2 > n) GS++; const S = 10 - GS, W = 1 << S, lim2 = ((12 - 1) << GS) ** 2, ib = width(n - 1);
  const run = v => { const cost = C[v], used = new Uint8Array(n), cell = Array.from({ length: W * W }, () => []); for (let j = 0; j < n; j++) cell[(B[j] >> GS << S) + (A[j] >> GS)].push(j);
    const rank = (a, b, i) => { const me = (A[i] - a) ** 2 + (B[i] - b) ** 2; if (me >= lim2) return -1; let q = 0; while (q * q <= me) q++; let r = 0; for (let y = Math.max(b - q, 0) >> GS; y <= Math.min(b + q, 1023) >> GS; y++) for (let x = Math.max(a - q, 0) >> GS; x <= Math.min(a + q, 1023) >> GS; x++) for (const j of cell[(y << S) + x]) { if (used[j]) continue; const d = (A[j] - a) ** 2 + (B[j] - b) ** 2; if (d < me || d === me && j < i) r++; } return r < 512 ? r : -1; };
    let a = 512, b = 512, pa = 0, pb = 0, c = 17, same = 0, per = 0; const L = []; // line starts: {x, y, t}
    for (let j = 0; j < n; j++) { const i = ord[j]; let r = j ? rank(a, b, i) : -1, how = 'p';
      if (r < 0) { if (j) esc += v === 'old'; let r2 = -1; if (v === 'line' && L.length >= 1 && j) { const l1 = L[L.length - 1], l0 = L[L.length - 2] || l1, sx = Math.min(Math.max(2 * l1.x - l0.x, 0), 1023), sy = Math.min(Math.max(2 * l1.y - l0.y, 0), 1023); r2 = rank(sx, sy, i); }
        cost.tok('R' + c, 63); if (r2 >= 0) { const [t, rb] = num(r2); cost.tok('L', t); addRaw(v, 'rank', rb); how = 'l'; } else { if (v === 'line' && j && L.length) { cost.tok('L', 63); esc2++; } addRaw(v, 'rank', ib); } }
      else { const [t, rb] = num(r); cost.tok('R' + c, t); addRaw(v, 'rank', rb); }
      used[i] = 1; const x = A[i], y = B[i];
      if (!j) addRaw(v, 'time', 64); else { const t1 = T[i], tp = T[ord[j - 1]], sm = t1 === tp ? 1 : 0; cost.tok('S' + same, sm); same = sm;
        if (!sm) { const k = Number(bitsOf(t1) - bitsOf(tp)), dist = Math.hypot(x - pa, y - pb);
          if (v === 'line' && how !== 'p' && L.length >= 2 && period > 0) { // predict the time from the line starts: t ~ t(l1) + (t(l1) - t(l0))
            const l1 = L[L.length - 1], l0 = L[L.length - 2], pred = Number(bitsOf(l1.t) - bitsOf(tp)) + Number(bitsOf(l1.t) - bitsOf(l0.t)), e = Math.round((k - pred) / period), rest = k - pred - Math.round(e * period); const [t, rb] = pos(zig(e)); cost.tok('LM', t); addRaw(v, 'mult', rb); const [t2, rb2] = pos(zig(rest)); cost.tok('LR', t2); addRaw(v, 'rest', rb2); }
          else if (!(period > 0)) { const [t, rb] = pos(zig(k)); cost.tok('M', t); addRaw(v, 'mult', rb); }
          else { let m = Math.round(k / period); if (m < 1) m = 1; if (k <= 0) { cost.tok('M' + far(dist, per), 63); addRaw(v, 'mult', 7 + w64(zig(k))); } else { const [t, rb] = pos(m - 1); cost.tok('M' + far(dist, per), t); addRaw(v, 'mult', rb); const z = zig(k - Math.round(m * period)), [t2, rb2] = pos(z); cost.tok('Q' + (m < 2 ? 0 : m < 4 ? 1 : m < 10 ? 2 : 3), t2); addRaw(v, 'rest', rb2); if (r >= 0) per = per > 0 ? per * .9 + .1 * dist / m : dist / m; } } } }
      if (how !== 'p' || !j) L.push({ x, y, t: T[i] });
      if (r < 0) { a = x; b = y; c = 17; } else { a = Math.min(Math.max(2 * x - pa, 0), 1023); b = Math.min(Math.max(2 * y - pb, 0), 1023); c = Math.min(r, 16); } pa = x; pb = y; } };
  for (const v of variants) run(v);
}
const grp = c => c[0] === 'R' || c === 'L' ? 'rank' : c[0] === 'S' ? 'same' : c[0] === 'M' || c === 'LM' ? 'mult' : 'rest';
console.log(`points ${N}, nodes ${nodes.length}, primary escapes ${esc} (${(esc / N * 100).toFixed(1)}%), still escaping after the line start ${esc2}`);
for (const v of variants) { const t = C[v].bits(grp), parts = {}; let all = 0; for (const g of new Set([...Object.keys(t), ...Object.keys(raw[v])])) { const b = (t[g] || 0) + (raw[v][g] || 0); parts[g] = +(b / 8 / N).toFixed(4); all += b; } console.log(v.padEnd(5), (all / 8 / N).toFixed(4), 'B/pt', JSON.stringify(parts)); }
