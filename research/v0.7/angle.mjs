// Scan angle per SRP node: today's coding (byte planes, raw or delta, deflate) against a prediction from the position,
// fitted per node and course (angle ~ a x + b y + c), with the residual coded the same way.
// usage: node research/v0.7/angle.mjs <repo> file.srp
// 2026-12-25, today's coding / value list / fit with residual in steps of the list (B/pt): Autzen demo 0.3456 / 0.1858 / 0.1456, Shizuoka 08ND8704 0.1989 / 0.2001 / 0.1152 (fit, raw residual 0.1137)
import zlib from 'node:zlib';
const [, , repo, file] = process.argv;
const { open, records } = await import(new URL(`file:///${repo.replace(/\\/g, '/')}/lib/node/tools.mjs`));
const F = await import(new URL(`file:///${repo.replace(/\\/g, '/')}/lib/core/format.mjs`));
const parts = await open(file), p = parts[0], RL = p.h.info.recordLength, fields = p.h.info.fields, fa = fields.find(f => f.name === 'angle'), fs_ = fields.find(f => f.name === 'source'), w = fa.width;
const z = b => zlib.deflateRawSync(b, { level: 9 }).length, best = (col, n) => Math.min(z(F.encodeColumn(col, n, w, 0, null)), z(F.encodeColumn(col, n, w, 1, null)));
const rd = (b, o) => (w === 2 ? b.readInt16LE(o) : (b[o] << 24 >> 24));
let N = 0, base = 0, lin = 0, linIdx = 0, coef = 0, dict = 0, hBase = 0, hLin = 0, hIdx = 0, dOnly = 0, hyb = 0;
const H = a => { const m = new Map(); for (const v of a) m.set(v, (m.get(v) || 0) + 1); let s = 0; for (const c of m.values()) s -= c * Math.log2(c / a.length); return s; };
for (const nd of p.nodes) {
  const n = nd.n; if (!n) continue; const { rec } = await records(p, nd); N += n;
  const X = new Float64Array(n), Y = new Float64Array(n), T = new Float64Array(n), A = new Int32Array(n), S = new Int32Array(n);
  for (let j = 0; j < n; j++) { const o = j * RL; X[j] = rec.readInt32LE(o); Y[j] = rec.readInt32LE(o + 4); A[j] = rd(rec, o + fa.offset); S[j] = rec.readUInt16LE(o + fs_.offset); T[j] = rec.readDoubleLE(o + 22); }
  const ord = [...Array(n).keys()].sort((a, b) => T[a] - T[b] || a - b);
  const col = Buffer.alloc(n * w); ord.forEach((i, j) => { if (w === 2) col.writeInt16LE(A[i], 2 * j); else col[j] = A[i] & 255; }); base += best(col, n); hBase += H(ord.map((i, j) => A[i] - (j ? A[ord[j - 1]] : 0)));
  // fit per course, centred on the node to keep the numbers small
  const cx = X.reduce((s, v) => s + v, 0) / n, cy = Y.reduce((s, v) => s + v, 0) / n, pred = new Float64Array(n), byS = new Map();
  for (let i = 0; i < n; i++) { if (!byS.has(S[i])) byS.set(S[i], []); byS.get(S[i]).push(i); }
  for (const idx of byS.values()) { // least squares a x + b y + c
    let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sa = 0, sxa = 0, sya = 0; const m = idx.length;
    for (const i of idx) { const x = X[i] - cx, y = Y[i] - cy, a = A[i]; sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sa += a; sxa += x * a; sya += y * a; }
    const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, m]], r = [sxa, sya, sa], det = m3 => m3[0][0] * (m3[1][1] * m3[2][2] - m3[1][2] * m3[2][1]) - m3[0][1] * (m3[1][0] * m3[2][2] - m3[1][2] * m3[2][0]) + m3[0][2] * (m3[1][0] * m3[2][1] - m3[1][1] * m3[2][0]);
    const D = det(M); let c3 = [0, 0, sa / m]; if (m >= 3 && Math.abs(D) > 1e-9) c3 = [0, 1, 2].map(k => det(M.map((row, q) => row.map((v, t) => (t === k ? r[q] : v)))) / D);
    const f32 = Float32Array.from(c3); for (const i of idx) pred[i] = f32[0] * (X[i] - cx) + f32[1] * (Y[i] - cy) + f32[2]; coef += 2 + 12; }
  const res = Buffer.alloc(n * w), resA = []; ord.forEach((i, j) => { const v = A[i] - Math.round(pred[i]); resA.push(v); if (w === 2) res.writeInt16LE(Math.max(-32768, Math.min(32767, v)), 2 * j); else res[j] = v & 255; }); lin += best(res, n); hLin += H(resA);
  // the same with the node's distinct values: residual in steps of the value list
  const vals = [...new Set(A)].sort((a, b) => a - b), at = new Map(vals.map((v, k) => [v, k])), near = v => { let lo = 0, hi = vals.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (vals[mid] < v) lo = mid + 1; else hi = mid; } return lo > 0 && Math.abs(vals[lo - 1] - v) <= Math.abs(vals[lo] - v) ? lo - 1 : lo; };
  const ri = Buffer.alloc(n), riA = []; ord.forEach((i, j) => { const d = at.get(A[i]) - near(pred[i]); riA.push(d); ri[j] = d & 255; }); linIdx += Math.min(z(ri), z(F.encodeColumn(ri, n, 1, 1, null))); hIdx += H(riA); dict += 2 + vals.length * w;
  // (a) the value list alone: index in time order, raw or delta
  const ix = Buffer.alloc(n); ord.forEach((i, j) => { ix[j] = at.get(A[i]); }); dOnly += vals.length > 255 ? best(col, n) : Math.min(z(ix), z(F.encodeColumn(ix, n, 1, 1, null)));
  // (c) a return of the same pulse takes the angle of the one before, others the fit
  const rh = Buffer.alloc(n); ord.forEach((i, j) => { const q = j ? ord[j - 1] : -1, same = q >= 0 && T[q] === T[i]; rh[j] = (at.get(A[i]) - (same ? at.get(A[q]) : near(pred[i]))) & 255; }); hyb += Math.min(z(rh), z(F.encodeColumn(rh, n, 1, 1, null)));
}
const f = v => (v / N).toFixed(4);
console.log({ points: N, nodes: p.nodes.length, width: w });
console.log('today (deflate of raw or delta, time order)        ', f(base), 'B/pt | order-0 entropy of the delta', f(hBase / 8));
console.log('position fit per course, residual deflated          ', f(lin + coef), 'B/pt (coefficients', f(coef), ') | entropy', f(hLin / 8 + coef));
console.log('value list alone, index raw or delta, deflated      ', f(dOnly + dict), 'B/pt');
console.log('fit, but a return of the same pulse takes the last  ', f(hyb + coef + dict), 'B/pt');
console.log('position fit, residual in steps of the value list   ', f(linIdx + coef + dict), 'B/pt (list', f(dict), ') | entropy', f(hIdx / 8 + coef + dict));
