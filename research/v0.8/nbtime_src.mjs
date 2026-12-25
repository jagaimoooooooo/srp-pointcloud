// estimate: code each GPS time in stored (spatial) order, predicted from the nearest earlier point in plane, as (lines a, pulses b, jitter).
// no order path needed: the time order can be rebuilt from the times. usage: node nbtime.mjs <repo> file.srp [nodes]
const [, , repo, file, lim] = process.argv, R = repo.replace(/\\/g, '/'), { open, records } = await import(`file:///${R}/lib/node/tools.mjs`);
const p = (await open(file))[0], RL = p.h.info.recordLength, g = p.h.info.fields.find(f => f.name === 'gps'), lsb = t => 2 ** (Math.floor(Math.log2(Math.abs(t))) - 52);
const nodes = p.nodes.filter(nd => nd.n && nd.coldLen).slice(0, +lim || 1e9); let P = 1.217e-6;
// pass 1: gather nearest-neighbour gaps (in pulses) to find the line period
const gaps = [], all = [];
for (const nd of nodes) { const { rec } = await records(p, nd), n = nd.n, X = new Float64Array(n), Y = new Float64Array(n), T = new Float64Array(n); let x0 = 1 / 0, x1 = -1 / 0, y0 = 1 / 0, y1 = -1 / 0;
  for (let j = 0; j < n; j++) { X[j] = rec.readInt32LE(j * RL); Y[j] = rec.readInt32LE(j * RL + 4); T[j] = rec.readDoubleLE(j * RL + g.offset); x0 = Math.min(x0, X[j]); x1 = Math.max(x1, X[j]); y0 = Math.min(y0, Y[j]); y1 = Math.max(y1, Y[j]); }
  const S = new Uint16Array(n); for (let j = 0; j < n; j++) S[j] = rec.readUInt16LE(j * RL + 18); const G = 64, cs = Math.max(1, Math.max(x1 - x0, y1 - y0) / G * 1.0001), cell = new Map(), nb = new Int32Array(n).fill(-1);
  for (let j = 0; j < n; j++) { const cx = Math.floor((X[j] - x0) / cs), cy = Math.floor((Y[j] - y0) / cs); let best = -1, bd = 1 / 0; for (let r = 0; r <= 3 && best < 0; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const l = cell.get(((cx + dx) * 4096 + cy + dy) * 65536 + S[j]); if (l) for (const i of l) { const d = (X[i] - X[j]) ** 2 + (Y[i] - Y[j]) ** 2; if (d < bd) { bd = d; best = i; } } }
    nb[j] = best; const k = (cx * 4096 + cy) * 65536 + S[j]; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(j); }
  all.push({ T, nb, n }); for (let j = 0; j < n; j++) if (nb[j] >= 0) gaps.push((T[j] - T[nb[j]]) / P); }
// line period: the most common |gap| above 1000 pulses, refined by the mean around it
const h = new Map(); for (const d of gaps) { const a = Math.abs(d); if (a > 1000 && a < 40000) { const b = Math.round(a / 20); h.set(b, (h.get(b) || 0) + 1); } } const peak = [...h.entries()].sort((a, b) => b[1] - a[1])[0][0] * 20;
let s = 0, c = 0; for (const d of gaps) { const a = Math.abs(d); if (Math.abs(a - peak) < 60) { s += a; c++; } } const L = s / c; console.log('nearest-neighbour gaps', gaps.length, 'line period ~', L.toFixed(1), 'pulses =', (L * P * 1e3).toFixed(3), 'ms');
// pass 2: cost model. symbols: a (lines, -8..8 else escape), b (pulses after removing a lines) bucketed, jitter (lsb units after removing whole pulses)
const ent = m => { let t = 0, b = 0; for (const v of m.values()) t += v; for (const v of m.values()) b += v * Math.log2(t / v); return b; }, bucket = v => { const z = v < 0 ? -2 * v - 1 : 2 * v, w = z ? 32 - Math.clz32(z) : 0; return [w, w > 1 ? w - 1 : 0]; };
const A = new Map(), B = new Map(), J = new Map(), Bctx = new Map(); let raw = 0, cnt = 0, first = 0, escA = 0, same = 0;
const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
for (const { T, nb, n } of all) for (let j = 0; j < n; j++) { cnt++; if (nb[j] < 0) { first++; raw += 64; continue; } const dt = T[j] - T[nb[j]]; if (dt === 0) { same++; inc(A, 'same'); continue; } const d = Math.round(dt / P), a = Math.round(d / L), bq = d - Math.round(a * L); if (Math.abs(a) > 8) { escA++; inc(A, 'esc'); const [w, r] = bucket(d); inc(B, 'E' + w); raw += r; } else { inc(A, a); const [w, r] = bucket(bq); inc(Bctx, (Math.abs(a) > 0 ? 'x' : 'o') + w); raw += r; }
  const jit = Math.round((dt - d * P) / lsb(T[j])); const [w2, r2] = bucket(jit); inc(J, w2); raw += r2; }
const tot = ent(A) + ent(B) + ent(Bctx) + ent(J) + raw; console.log({ points: cnt, firsts: first, same: +(same / cnt).toFixed(3), lineEscapes: +(escA / cnt).toFixed(3) });
console.log('B/pt: lines', (ent(A) / 8 / cnt).toFixed(4), 'pulses', ((ent(B) + ent(Bctx)) / 8 / cnt).toFixed(4), 'jitter', (ent(J) / 8 / cnt).toFixed(4), 'raw bits', (raw / 8 / cnt).toFixed(4), 'total', (tot / 8 / cnt).toFixed(4));
console.log('lines a:', [...A.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([k, v]) => `${k}:${(v / cnt).toFixed(3)}`).join(' '));
console.log('pulse bucket (o=same line, x=other line):', [...Bctx.entries()].sort((x, y) => y[1] - x[1]).slice(0, 16).map(([k, v]) => `${k}:${(v / cnt).toFixed(3)}`).join(' '));
