// SRP v0.8 to v0.11 draft - shared by the converter, the tools and the browser viewer (no dependencies)
export const MAGIC = 0x1a505253, HEADER = 256, NCTX = 426, MODEL = NCTX * 64 * 2, ACTX = 258, OLDACTX = 102, // contexts of the attribute model, and before version 0.11
  GROUPS = 8, AMODEL = ACTX * 64 * 2 + 2 + GROUPS * 65537 * 2, REGIONS = ['core', 'fine', 'class', 'style', 'cold']; // AMODEL: most bytes the attribute model unpacks to
// Points are chosen in steps. Step k holds the points that keep a distance of spacing(h, k) to all points chosen before,
// so every step covers the whole scene evenly and has about twice the points of the step before. A segment is one step of one node
// (or a few steps, when they are small); k is its first step.
export const spacing = (h, k) => h.step0 * 2 ** (-k / h.perLevel);
// Stored order of the points of a node: segment after segment, inside a segment by sort key. Positions, exact low bits and the style region
// follow it. The cold region follows acquisition time instead, because everything in it compresses far better that way.
export const lowBits = (h, d) => Math.max(0, h.rootLog2 - d - h.hiBits);
export const fineLen = (n, bit) => Math.ceil(bit * n / 8); // bit: bits per point, nd.bit
// A coarse axis (version 0.9): every coordinate of the node is r + a multiple of k, because the points come from a file with a coarser step.
// Then the low bits say which of the few such values inside the cell it is. at, step: what the first one of cell c follows from; bits: per point
export const coarse = (o, lb, k, r) => { const side = 2 ** lb, most = Math.ceil(side / k); return { k, at: ((r - o) % k + k) % k, step: side % k, bits: most > 1 ? 32 - Math.clz32(most - 1) : 0 }; };
export const unfold = (v, c, g) => { const f = (g.at - c * g.step) % g.k; return (f < 0 ? f + g.k : f) + v * g.k; }; // stored value v in cell c (upper 10 bits) -> low bits
// Colours (version 0.10): core holds the upper bits of R, G and B, the column color_low the info.color.low bits below them (R lowest). v: byte from decode(),
// k: 0 R, 1 G, 2 B. Without the low bits a colour is shown in the middle of its step, at most 2 of 255 off
export const roughColor = (color, v) => color.low ? (v << color.low | 1 << color.low - 1) & 255 : v;
export const fullColor = (color, v, low, k) => color.low ? (v << color.low | low >> color.low * k & 2 ** color.low - 1) & 255 : v;
export const nodeOrigin = (h, nd, a) => h.root[a] + [nd.x, nd.y, nd.z][a] * 2 ** (h.rootLog2 - nd.d);
const CRC = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; CRC[i] = c; }
export function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; }

// ---------- core codec: thin wrapper round codec.wasm
export async function createCodec(wasm) {
  const { instance: { exports: X } } = await WebAssembly.instantiate(wasm, {}), base = X.__heap_base.value + 15 & ~15, size = n => n * 2304; let T = 0, TA = 0, from0 = base; X.init();
  const need = b => { const have = X.memory.buffer.byteLength; if (b > have) X.memory.grow(Math.ceil((b - have) / 65536)); };
  const plan = (from, ...sizes) => { const r = []; for (const s of sizes) { r.push(from); from = Math.ceil((from + s) / 16) * 16; } need(from + 64); return r; };
  const CELLS = 4 * 16390, K = { X, plan, get start() { return from0; }, u8: (p, n) => new Uint8Array(X.memory.buffer, p, n), u16: (p, n) => new Uint16Array(X.memory.buffer, p, n), u32: (p, n) => new Uint32Array(X.memory.buffer, p, n), f64: (p, n) => new Float64Array(X.memory.buffer, p, n), CELLS,
    setModel(freq, attr = null) { const [f, t, ta] = plan(base, MODEL, size(NCTX), size(ACTX)); this.u16(f, MODEL / 2).set(freq); X.tables(f, t, NCTX); T = t; TA = ta; from0 = ta + size(ACTX); if (attr) this.setAttributeModel(attr); },
    // blob: what the attribute model of the file unpacks to, as 16-bit words: the frequencies, and from version 0.11 on the number of scanners (0: no intensity
    // column) and for each of them its intensities: how many - 1, then the first value and the differences
    setAttributeModel(blob) { const n = blob.length > OLDACTX * 64 ? ACTX : OLDACTX, [f] = plan(from0, 2 * 64 * ACTX), bad = () => { throw new Error('the file is damaged: its attribute model is incomplete'); }; if (blob.length < n * 64) bad();
      this.u16(f, 64 * ACTX).fill(0).set(blob.subarray(0, n * 64)); X.tables(f, TA, ACTX); this.values = null; if (n === OLDACTX) return; let o = n * 64; const G = blob[o++]; if (!(G <= GROUPS)) bad(); this.values = [];
      for (let k = 0; k < G; k++) { const m = blob[o++] + 1, v = new Uint16Array(m); if (!(o + m <= blob.length)) bad(); for (let i = 0, x = 0; i < m; i++) v[i] = x += blob[o++]; this.values.push(v); } },
    // seg: compressed segments, count: points in each, nd: { cub, ax }. state: what an earlier call returned for the segments before these.
    // Returns 10:10:10 positions and RGBA of the points of segments from.., and with keep the state for the next segments
    decode(seg, count, nd, from = 0, state = null, keep = false) { const S = seg.length, sum = (a, b) => { let t = 0; for (let i = a; i < b; i++) t += count[i]; return t; }, q0 = state ? state.q : 0, all = q0 + sum(0, S), total = sum(from, S), big = Math.max(...seg.map(p => p.length)), most = Math.max(...count.slice(0, S));
      let [i, M, M2, g, P, pt, hd, cp, ci, p, c] = plan(from0, big + 8, 4 * all, 4 * all, 4 * all + 32, 4 * most, 12 * all, CELLS, 12 * all + 48, 4 * all, 4 * most, 4 * most), q = q0, w = 0; const pos = new Uint32Array(total), rgba = new Uint8Array(4 * total); if (state) { this.u32(M, q).set(state.M); this.u8(pt, 12 * q).set(state.pt); }
      seg.forEach((b, s) => { const m = count[s]; this.u8(i, b.length).set(b); const la = b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24; X.decA(nd.cub, q, m, i + 4, T, M, g, P); if (!this.keysFit(nd.cub, q, m, g, P)) throw new Error('damaged node'); X.decB(nd.cub, nd.ax, q, m, i + 4 + la, T, P, pt, hd, cp, ci, p, c); if (s < S - 1 || keep) { X.mergeKeys(q, M, m, P, M2); [M, M2] = [M2, M]; } q += m; if (s >= from) { pos.set(this.u32(p, m), w); rgba.set(this.u8(c, 4 * m), 4 * w); w += m; } });
      return { pos, rgba, m: total, state: keep ? { q, M: this.u32(M, q).slice(), pt: this.u8(pt, 12 * q).slice() } : null }; },
    // what decA read, before decB uses it: the counts of the gaps add up to m, and the keys rise and stay inside the node. A damaged file
    // that fails this would make decB write outside of its grid
    keysFit(cub, q, m, gaps, keys) { if (q) { const G = this.u32(gaps, q + 1); let n = 0; for (let i = 0; i <= q; i++) n += G[i]; if (n !== m) return false; } const P = this.u32(keys, m); let last = 0, bad = 0; for (let j = 0; j < m; j++) { const k = P[j]; bad |= k < last; last = k; } return !bad && last >>> (cub ? 30 : 20) === 0; },
    // intensity, class or both of all points, stored order. Fewer steps in count and pos give the points of these steps alone. pos: positions of the whole node
    style(b, count, nd, pos) { const n = pos.length, has = b[0]; if (!has) return {}; if (has & 4) return this.scan(b, count, nd, pos); const [i, p, pt, I, C, hd, cp, ci, cnt] = plan(from0, b.length + 8, 4 * n, 12 * n, 2 * n, n, CELLS, 12 * n + 48, 4 * n, 4 * count.length); this.u8(i, b.length - 4).set(b.subarray(4)); this.u32(p, n).set(pos); this.u32(cnt, count.length).set(count); X.fillPt(n, nd.ax, p, pt); X.decStyle(nd.cub, count.length, cnt, i, TA, pt, has & 1 ? I : 0, has & 2 ? C : 0, hd, cp, ci);
      const mul = b[2] | b[3] << 8, out = {}; if (has & 1) { const v = this.u16(I, n).slice(); if (mul > 1) for (let j = 0; j < n; j++) v[j] *= mul; out.intensity = new Uint8Array(v.buffer); } if (has & 2) out.class = this.u8(C, n).slice(); return out; },
    // version 0.11: the scanner of every point and the intensities. b[0]: 4, and 1 if there are intensities
    scan(b, count, nd, pos) { const V = this.values || [], G = Math.max(1, V.length), n = pos.length, [i, p, pt, I, C, hd, cp, ci, cnt, Q, J] = plan(from0, b.length + 8, 4 * n, 12 * n, 2 * n, n, CELLS, 12 * n + 48, 4 * n, 4 * count.length, 12 * n + 48, 2 * n + 8); this.u8(i, b.length - 4).set(b.subarray(4)); this.u32(p, n).set(pos); this.u32(cnt, count.length).set(count); X.fillPt(n, nd.ax, p, pt);
      this.u8(C, n).fill(0); const ints = b[0] & 1, out = {}; if (ints && !V.length || !X.decScan(nd.cub, count.length, cnt, i, TA, pt, ints ? I : 0, C, G, hd, cp, ci, Q, J)) throw new Error('damaged node'); if (G > 1) out.scanner = this.u8(C, n).slice();
      if (ints) { const r = this.u16(I, n), v = new Uint16Array(n), c = this.u8(C, n); for (let j = 0; j < n; j++) { const L = V[c[j]], k = r[j]; if (k >= L.length) throw new Error('damaged node'); v[j] = L[k]; } out.intensity = new Uint8Array(v.buffer); } return out; },
    // version 0.11: the lower bits of the colours, stored order. rgba: what decode() returned for the whole node
    low(b, nd, pos, rgba) { const n = pos.length, [i, p, pt, L, hd, cp, ci, cnt] = plan(from0, b.length + 8, 4 * n, 12 * n, n, CELLS, 12 * n + 48, 4 * n, 4 * nd.count.length); this.u8(i, b.length).set(b); this.u32(cnt, nd.count.length).set(nd.count); this.u32(p, n).set(pos); X.fillPt(n, nd.ax, p, pt); this.u8(p, 4 * n).set(rgba); X.fillColor(n, p, pt); X.decLow(nd.cub, nd.count.length, cnt, i, TA, pt, L, hd, cp, ci); return this.u8(L, n).slice(); },
    // order[j] = stored index of the point that is number j in time, and the times. only: stop at the point with this stored index
    path(b, nd, pos, unit, period, line, only = -1) { const n = pos.length, [i, p, pt, hd, nx, pv, E, cand, o, t] = plan(from0, b.length + 8, 4 * n, 12 * n, CELLS, 4 * n, CELLS, 12 * n, 8 * 520, 4 * n, 8 * n); this.u8(i, b.length).set(b); this.u32(p, n).set(pos); X.fillPt(n, nd.ax, p, pt); const m = X.decPath(n, only, pt, i, TA, 1, unit, period, line, hd, nx, pv, E, cand, o, t); return { order: this.u32(o, m).slice(), time: this.f64(t, m).slice() }; } };
  return K;
}
// exact low bits (stored order) -> x, y, z per point. grid: nd.grid, and then pos: the positions of the same points
export function decodeFine(b, n, lb, grid = null, pos = null, skip = 0) { if (grid) return decodeCoarse(b, n, grid, pos, skip); const o = new Uint32Array(3 * n), k = 2 ** lb - 1; let acc = b[0] >>> skip, have = 8 - skip, p = 1; if (lb) for (let i = 0; i < 3 * n; i++) { while (have < lb) { acc = (acc | b[p++] << have) >>> 0; have += 8; } o[i] = acc & k; acc = lb === 32 ? 0 : acc >>> lb; have -= lb; } return o; }
function decodeCoarse(b, n, grid, pos, skip) { const o = new Uint32Array(3 * n); let acc = b[0] >>> skip, have = 8 - skip, p = 1; for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const g = grid[a], w = g.bits; while (have < w) { acc = (acc | b[p++] << have) >>> 0; have += 8; } o[3 * i + a] = unfold(acc & 2 ** w - 1, pos[i] >>> 10 * a & 1023, g); acc >>>= w; have -= w; } return o; }
export const packLow = (x, y, z, lb) => lb <= 10 ? x | y << 10 | z << 20 : x >>> lb - 10 | y >>> lb - 10 << 10 | z >>> lb - 10 << 20; // what the GPU gets: 20 bits per axis in all

// ---------- attributes: columns of w-byte values, split in byte planes, one deflate stream per region and node
// method bit 0: difference to the previous value (zigzag); bit 1: points regrouped by source id first
export function grouping(src) { const n = src.length, m = new Map(); for (const v of src) m.set(v, (m.get(v) || 0) + 1); const at = new Map(); let s = 0; for (const k of [...m.keys()].sort((a, b) => a - b)) { at.set(k, s); s += m.get(k); } const o = new Uint32Array(n); for (let i = 0; i < n; i++) { const k = src[i], p = at.get(k); o[p] = i; at.set(k, p + 1); } return o; }
const wrap = { 1: v => v << 24 >> 24, 2: v => v << 16 >> 16, 4: v => v | 0 };
const read = (b, o, w) => w === 1 ? b[o] : w === 2 ? b[o] | b[o + 1] << 8 : (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
export function encodeColumn(col, n, w, method, group) { // col: n*w bytes, little endian
  const out = new Uint8Array(n * w), at = method & 2 ? i => group[i] : i => i;
  if (!(method & 1)) { for (let i = 0; i < n; i++) { const o = at(i) * w; for (let k = 0; k < w; k++) out[k * n + i] = col[o + k]; } return out; }
  if (w === 8) { const v = new BigInt64Array(col.buffer.slice(col.byteOffset, col.byteOffset + 8 * n)); let p = 0n; for (let i = 0; i < n; i++) { const x = v[at(i)], d = BigInt.asIntN(64, x - p); p = x; const z = BigInt.asUintN(64, d << 1n ^ d >> 63n); let lo = Number(z & 0xffffffffn), hi = Number(z >> 32n); for (let k = 0; k < 4; k++) { out[k * n + i] = lo >>> 8 * k; out[(k + 4) * n + i] = hi >>> 8 * k; } } return out; }
  let p = 0; const f = wrap[w]; for (let i = 0; i < n; i++) { const x = read(col, at(i) * w, w), d = f(x - p), z = d << 1 ^ d >> 31; p = x; for (let k = 0; k < w; k++) out[k * n + i] = z >>> 8 * k; } return out;
}
export function decodeColumn(b, n, w, method, group) {
  const col = new Uint8Array(n * w), at = method & 2 ? i => group[i] : i => i;
  if (!(method & 1)) { for (let i = 0; i < n; i++) { const o = at(i) * w; for (let k = 0; k < w; k++) col[o + k] = b[k * n + i]; } return col; }
  if (w === 8) { const v = new BigInt64Array(col.buffer); let p = 0n; for (let i = 0; i < n; i++) { let lo = 0, hi = 0; for (let k = 0; k < 4; k++) { lo |= b[k * n + i] << 8 * k; hi |= b[(k + 4) * n + i] << 8 * k; } const z = BigInt(hi >>> 0) << 32n | BigInt(lo >>> 0), d = z >> 1n ^ -(z & 1n); p = BigInt.asIntN(64, p + d); v[at(i)] = p; } return col; }
  let p = 0; for (let i = 0; i < n; i++) { let z = 0; for (let k = 0; k < w; k++) z |= b[k * n + i] << 8 * k; p = p + (z >>> 1 ^ -(z & 1)) | 0; const o = at(i) * w; for (let k = 0; k < w; k++) col[o + k] = p >>> 8 * k; } return col;
}
// kind 3: the distinct values of the column (2 to 256, rising), then for each point the number of its value in that list, coded with an adaptive
// carryless range coder of 32 bits. Context: the number of the point before (0 for the first). Each context starts with all counts 1, a coded
// number adds 32 to its count, and a context whose total passes 2^15 halves its counts (rounding up). u8 count - 1, count * w bytes, coded bytes
const TOP = 2 ** 24, BOT = 2 ** 16, CTXMAX = 2 ** 15;
const ctxModel = K => { const f = new Uint16Array(K * K), t = new Uint32Array(K), on = new Uint8Array(K); return { f, t, row(c) { if (!on[c]) { on[c] = 1; f.fill(1, c * K, c * K + K); t[c] = K; } return c * K; }, up(c, s) { const o = c * K; f[o + s] += 32; if ((t[c] += 32) > CTXMAX) { let u = 0; for (let k = 0; k < K; k++) u += f[o + k] = f[o + k] + 1 >>> 1; t[c] = u; } } }; };
export function encodeCtx(col, n, w) { // -> bytes, or null when the column does not fit (wider than 4 bytes, one value, more than 256 values)
  if (w > 4) return null; const v = new Array(n); for (let i = 0; i < n; i++) v[i] = read(col, i * w, w); const list = [...new Set(v)].sort((a, b) => a - b), K = list.length; if (K < 2 || K > 256) return null;
  const at = new Map(list.map((x, k) => [x, k])), out = [K - 1], M = ctxModel(K); for (const x of list) for (let q = 0; q < w; q++) out.push(x >>> 8 * q & 255); let L = 0, R = 2 ** 32 - 1, c = 0;
  for (let i = 0; i < n; i++) { const s = at.get(v[i]), o = M.row(c); let lo = 0; for (let k = 0; k < s; k++) lo += M.f[o + k]; const r = Math.floor(R / M.t[c]); L += r * lo; R = r * M.f[o + s];
    for (;;) { if (Math.floor(L / TOP) !== Math.floor((L + R) / TOP)) { if (R >= BOT) break; R = BOT - L % BOT; } out.push(Math.floor(L / TOP)); L = L % TOP * 256; R *= 256; } M.up(c, s); c = s; }
  for (let k = 0; k < 4; k++) { out.push(Math.floor(L / TOP)); L = L % TOP * 256; } return Uint8Array.from(out); }
export function decodeCtx(b, n, w) {
  const K = b[0] + 1, list = []; for (let k = 0; k < K; k++) list.push(read(b, 1 + k * w, w)); const col = new Uint8Array(n * w), M = ctxModel(K); let p = 1 + K * w, L = 0, R = 2 ** 32 - 1, C = 0, c = 0; const next = () => p < b.length ? b[p++] : 0; for (let k = 0; k < 4; k++) C = C * 256 + next();
  for (let i = 0; i < n; i++) { const o = M.row(c), r = Math.floor(R / M.t[c]), v = Math.min(M.t[c] - 1, Math.floor((C - L) / r)); let s = 0, lo = 0; while (lo + M.f[o + s] <= v) lo += M.f[o + s++]; L += r * lo; R = r * M.f[o + s];
    for (;;) { if (Math.floor(L / TOP) !== Math.floor((L + R) / TOP)) { if (R >= BOT) break; R = BOT - L % BOT; } C = C % TOP * 256 + next(); L = L % TOP * 256; R *= 256; }
    const x = list[s]; for (let q = 0; q < w; q++) col[i * w + q] = x >>> 8 * q; M.up(c, s); c = s; } return col; }
function readCold(h, cold) {
  const timed = cold[0] & 1, tm = h.info.time, list = h.info.fields.filter(f => f.region === 'cold' && !(timed && f.name === 'gps')), dv = new DataView(cold.buffer, cold.byteOffset, cold.byteLength), paths = []; let at, o = 4 * list.length;
  const path = (period, line, len) => { paths.push({ period: period ? tm.periods[period - 1] : 0, line, b: cold.subarray(at, at + len) }); at += len; };
  if (cold[0] & 4) { at = 4 + 16 * cold[1]; for (let q = 4, k = 0; k < cold[1]; k++, q += 16) path(cold[q], dv.getFloat64(q + 8, true), dv.getUint32(q + 4, true)); } // from version 0.11 on: one time block per scanner
  else { at = cold[0] & 2 ? 16 : 8; path(cold[1], at > 8 ? dv.getFloat64(8, true) : 0, dv.getUint32(4, true)); }
  const b = cold.subarray(at); return { timed, unit: tm?.unit, paths, cols: list.map((f, q) => { const l = b[4 * q + 1] | b[4 * q + 2] << 8 | b[4 * q + 3] << 16, part = b.subarray(o, o + l); o += l; return { name: f.name, w: f.width, kind: b[4 * q] & 15, method: b[4 * q] >> 4, part }; }) };
}
// stored index and time of all points in time order, scanner after scanner. only: stops at the point with this stored index, and leaves out the scanners
// before its own: their places stay 0. end: how many places are filled or left out
function timeOrder(K, nd, pos, c, scanner, only = -1) {
  const n = pos.length, order = new Uint32Array(n), time = new Float64Array(n), lists = []; if (c.paths.length < 2) lists.push(null); else { const by = new Map(); for (let i = 0; i < n; i++) { const g = scanner?.[i]; let l = by.get(g); if (!l) by.set(g, l = []); l.push(i); } lists.push(...[...by.keys()].sort((a, b) => a - b).map(g => by.get(g))); }
  if (!scanner && c.paths.length > 1) throw new Error('the style region is needed to read the cold region of a node with several scanners'); if (lists.length !== c.paths.length) throw new Error('damaged node'); let end = 0;
  for (const [q, l] of lists.entries()) { const m = l ? l.length : n, { b, period, line } = c.paths[q], at = only < 0 ? -1 : l ? l.indexOf(only) : only; if (only >= 0 && at < 0) { end += m; continue; }
    const r = K.path(b, nd, l ? Uint32Array.from(l, i => pos[i]) : pos, c.unit, period, line, at); if (only < 0 && r.order.length < m) throw new Error('damaged time block'); for (let j = 0; j < r.order.length; j++) { order[end + j] = l ? l[r.order[j]] : r.order[j]; time[end + j] = r.time[j]; } end += r.order.length; if (only >= 0) break; }
  return { order, time, end };
}
// class and style region of one node: u8 what is there (1 intensity, 2 class, 3 both: before version 0.10), u8 0, u16 factor of the intensities, coded block.
// style: one such block or several, e.g. [class, style]. An empty one is skipped. From version 0.11 on style starts with 4 or 5: see scan()
// cold region of one node: u8 1 if in time order (+ 4), u8 number of time blocks, u16 0, 16 bytes per time block (u8 number of the pulse period, 0 none; 3 bytes 0;
// u32 length; f64 scan period, 0 none), the time blocks, then 4 bytes per column (kind | method << 4, 24-bit length) and the columns. Before version 0.11 there
// is one time block: u8 1 (+ 2), u8 number of the pulse period, u16 0, u32 length, [f64 scan period]
// kind 0: one value for all, 1: deflate, 2: stored, 3: range coded (method 0), 4: lower bits of the colours, in stored order.
// Returns columns in stored order. inflate: bytes -> bytes (may be async). pos, rgba: what decode() returned for the whole node. rgba is needed for color_low
// from version 0.11 on
const styles = (K, style, nd, pos) => Object.assign({}, ...[].concat(style).filter(b => b?.length).map(b => K.style(b, nd.count, nd, pos)));
const lows = (K, c, nd, pos, rgba) => { if (!rgba) throw new Error('the colours of decode() are needed to read color_low'); return K.low(c.part, nd, pos, rgba); };
// style is needed for cold as well: from version 0.11 on it tells the scanner of every point
export async function decodeAttributes(h, K, nd, pos, style, cold, inflate, rgba = null) {
  const n = nd.n, { scanner, ...out } = styles(K, style, nd, pos); if (!cold) return out; const c = readCold(h, cold), path = c.timed ? timeOrder(K, nd, pos, c, scanner) : null; let group = null;
  if (path) { const t = new Float64Array(n); for (let j = 0; j < n; j++) t[path.order[j]] = path.time[j]; out.gps = new Uint8Array(t.buffer); }
  for (const q of c.cols) { const { name, w, kind, method, part } = q; let v; if (kind === 4) { out[name] = lows(K, q, nd, pos, rgba); continue; }
    if (kind === 0) { v = new Uint8Array(n * w); for (let i = 0; i < n; i++) v.set(part, i * w); } else v = kind === 3 ? decodeCtx(part, n, w) : decodeColumn(kind === 1 ? await inflate(part) : part, n, w, method, group);
    if (name === 'source') { const s = new Array(n); for (let i = 0; i < n; i++) s[i] = read(v, i * w, w); group = grouping(s); } if (path && kind) { const u = new Uint8Array(n * w); for (let j = 0; j < n; j++) for (let k = 0; k < w; k++) u[path.order[j] * w + k] = v[j * w + k]; v = u; } out[name] = v; }
  return out;
}
// the same for the one point with stored index i, without decoding what lies behind it: every column holds the w bytes of that point alone
export async function decodePoint(h, K, nd, pos, style, cold, inflate, i, rgba = null) {
  const n = nd.n, out = {}, { scanner, ...all } = styles(K, style, nd, pos); for (const k in all) { const w = all[k].length / n; out[k] = all[k].slice(i * w, i * w + w); } if (!cold) return out;
  const c = readCold(h, cold), path = c.timed ? timeOrder(K, nd, pos, c, scanner, i) : null, j = path ? path.end - 1 : i, grouped = c.cols.some(q => q.method & 2); let group = null; if (path) { if (path.order[j] !== i) throw new Error('damaged time block'); out.gps = new Uint8Array(path.time.slice(j, j + 1).buffer); }
  for (const q of c.cols) { const { name, w, kind, method, part } = q; if (kind === 0) { out[name] = part.slice(0, w); continue; } if (kind === 4) { out[name] = lows(K, q, nd, pos, rgba).slice(i, i + 1); continue; } const src = grouped && name === 'source', v = kind === 3 ? decodeCtx(part, src ? n : j + 1, w) : decodeColumn(kind === 1 ? await inflate(part) : part, n, w, method, group); if (src) group = grouping(Array.from({ length: n }, (_, q) => read(v, q * w, w))); out[name] = v.slice(j * w, j * w + w); }
  return out;
}

// ---------- header, directory, index pages
// base: where this part starts in the file. Later surveys can be appended as whole parts; next says where the following part starts (0 = none)
// From version 0.11 on the header, the pages, the metadata and every unit that is read on its own have a CRC32
const DAMAGED = 'the file is damaged: a part of it does not match its checksum';
export const same = (b, sum) => { if (crc32(b) !== sum) throw Object.assign(new Error(DAMAGED), { sum: true }); return b; }; // sum: another copy of the bytes may be right
export const tail = (h, len) => h.checked && len ? 4 : 0; // bytes behind a unit of this length
export const table = (h, b) => h.checked ? same(b, h.attrCrc) : b; // the model of the attributes, still packed
export function unit(h, b) { if (!h.checked || !b.length) return b; const n = b.length - 4; if (n < 1) throw new Error(DAMAGED); return same(b.subarray(0, n), new DataView(b.buffer, b.byteOffset + n, 4).getUint32(0, true)); } // a unit as it was read, with its tail -> without, checked
export function take(h, f, at, len) { const n = len + tail(h, len), b = f.subarray(at, at + n); if (b.length < n) throw new Error('the file ends too early: incomplete copy?'); return unit(h, b); } // the same from a file in memory
// where the exact low bits of step i are. From version 0.11 on a step is a unit that starts at a byte of its own; before, the steps followed each other without a gap, and the first skip bits belong to the step before
export function lowAt(h, nd, i) { let at = nd.fine; if (h.checked) { for (let q = 0; q < i; q++) { const l = fineLen(nd.count[q], nd.bit); at += l + tail(h, l); } return { at, len: fineLen(nd.count[i], nd.bit), skip: 0 }; } const n = nd.bit * nd.count.slice(0, i).reduce((a, b) => a + b, 0), a = Math.floor(n / 8); return { at: at + a, len: Math.ceil((n + nd.bit * nd.count[i]) / 8) - a, skip: n % 8 }; }
export function decodeLow(steps, count, lb, grid, pos) { const o = new Uint32Array(3 * pos.length); let n = 0; steps.forEach(({ b, skip }, i) => { const m = n + count[i]; o.set(decodeFine(b, count[i], lb, grid, pos.subarray(n, m), skip), 3 * n); n = m; }); return o; } // steps: { b, skip } of the first steps of a node, as lowAt() says
export const readLow = (h, f, nd, pos) => decodeLow(nd.count.map((_, i) => { const { at, len, skip } = lowAt(h, nd, i); return { b: take(h, f, at, len), skip }; }), nd.count, nd.lb, nd.grid, pos); // all steps, from a file in memory
export function readHeader(buf, base = 0) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), u64 = o => Number(dv.getBigUint64(o, true)), at = o => base + u64(o), f3 = o => [0, 8, 16].map(i => dv.getFloat64(o + i, true)), i3 = o => [0, 4, 8].map(i => dv.getInt32(o + i, true));
  if (dv.getUint32(0, true) !== MAGIC) throw Object.assign(new Error('not an SRP file'), { sum: true }); if (buf[4] !== 0 || buf[5] < 8 || buf[5] > 11) throw Object.assign(new Error(`SRP ${buf[4]}.${buf[5]} is not supported by this 0.11 reader`), { sum: true }); // what comes before the checksum of the header can be damaged on the way as well
  if (buf[5] > 10) { same(Uint8Array.from([...buf.subarray(0, 216), ...buf.subarray(224, 248), ...buf.subarray(252, 256)]), dv.getUint32(248, true)); if (dv.getUint32(240, true)) throw new Error('the file needs a newer reader'); } // without the pointer to the next part, which appending changes
  const h = { base, checked: buf[5] > 10, metaCrc: dv.getUint32(232, true), attrCrc: dv.getUint32(236, true), version: buf[4] + '.' + buf[5], split: buf[5] > 9, perLevel: buf[6], points: u64(8), nodes: u64(16), scale: f3(24), offset: f3(48), root: i3(72), rootLog2: buf[84], gridLog2: buf[85], hiBits: buf[86], levels: buf[87], dirOff: at(88), dirLen: dv.getUint32(96, true), dirRaw: dv.getUint32(100, true), firstRead: at(104),
    regions: { core: at(112), fine: at(120), ...(buf[5] > 9 && { class: at(224) }), style: at(128), cold: at(136) }, meta: at(144), fileLen: u64(152), min: i3(160), max: i3(172), dirCrc: dv.getUint32(184, true), step0: dv.getFloat64(192, true), attrOff: at(200), attrLen: dv.getUint32(208, true), next: u64(216) };
  if (h.next && (h.fileLen < HEADER || h.next < base + h.fileLen)) throw new Error('the file is damaged: the next part does not follow this one'); // or a reader would walk the same parts for ever (#203)
  if (h.fileLen < HEADER) throw new Error('the file is damaged: its length is shorter than a header'); if (h.nodes > h.fileLen / 4) throw new Error('the file is damaged: it does not have as many nodes as its header says'); // every node has a checksum of 4 bytes in its part
  h.paged = h.unpacked = 0; return h;
}
// Before the page of nd is read: counts it, once. One large page pointed to over and over would be read again and again (#223), and a deflate stream can claim 1000 times its length (#229).
// 8 times the length of the part and 1 MiB more is far above what real files need. The directory is not counted: its JSON holds texts of the source, e.g. a WKT with much padding. Returns the length the page may unpack to
export function takePage(h, nd) { const p = nd.page; if (!p.taken) { if ((h.paged += p.len) > h.fileLen || (h.unpacked += p.raw) > 8 * h.fileLen + 1048576) throw new Error('the file is damaged: its index pages are larger than the part'); p.taken = true; } return p.raw; }
// for browsers. most: the length it may have, more is damage
export async function inflate(b, most = Infinity) {
  const s = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw')); if (most === Infinity) return new Uint8Array(await new Response(s).arrayBuffer());
  const rd = s.getReader(), v = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; if ((n += value.length) > most) { rd.cancel().catch(() => {}); throw new Error('the file is damaged: a part of the index is longer than it says'); } v.push(value); }
  const o = new Uint8Array(n); n = 0; for (const q of v) { o.set(q, n); n += q.length; } return o;
}
export function readDirectory(h, dir) { // directory: json length, json, display model, then one root page per tree
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), jl = dv.getUint32(0, true); h.info = JSON.parse(new TextDecoder().decode(dir.subarray(4, 4 + jl))); if (h.info.color?.low > 2) throw new Error('directory is damaged'); let o = 4 + jl; h.model = new Uint16Array(Uint8Array.prototype.slice.call(dir, o, o + MODEL).buffer); o += MODEL; h.known = [];
  h.trees = h.info.trees.map((t, i) => { const len = dv.getUint32(o, true), nodes = readPage(h, i, null, dir.subarray(o + 4, o + 4 + len)); o += 4 + len; return nodes; }); return h;
}
// place of a node on a Hilbert curve over the whole root square. Nodes that are close on the ground end up close in the file, whatever their level
export function hilbert(nd) { let x = (2 * nd.x + 1) * 2 ** (24 - nd.d), y = (2 * nd.y + 1) * 2 ** (24 - nd.d), v = 0; for (let s = 2 ** 24; s >= 1; s /= 2) { const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0; v += s * s * (3 * rx ^ ry); if (!ry) { if (rx) { x = 2 * s - 1 - (x & 2 * s - 1); y = 2 * s - 1 - (y & 2 * s - 1); } [x, y] = [y, x]; } x &= s - 1; y &= s - 1; } return v; }
export const curveOrder = nodes => { for (const q of nodes) q.curve = hilbert(q); return [...nodes].sort((a, b) => a.curve - b.curve); };
// A page holds consecutive levels of one subtree. Keys and byte offsets are not stored: inside a page every run (the points of one step) and every
// other region follows the Hilbert order of its nodes, so one start offset per run is enough.
// page: u16 levels, u16 0, u32 nodes, child pages, runs, u64 fine, class, style, cold, runs * (u32 step, u64 start);
// nodes: u8 mask, segments, zlo, zhi, spacing, kind (1 cubic | axis of h << 1), u16 coarse axes (5 bits each: 0 or 1 + number in info.steps), u32 class, style, cold, segments * (u8 step, u24 points, u32 bytes); child pages: u64 offset, u32 bytes, raw bytes, CRC32. Every unit that is not empty has 4 more bytes, its CRC32, behind the length that is said here. Before version 0.11 there are no checksums, and fine is one run of bits per node. Before version 0.10 the class was part of style, and there is no start and no length for it
export function readPage(h, tree, owner, page) {
  const dv = new DataView(page.buffer, page.byteOffset, page.byteLength), u32 = o => dv.getUint32(o, true), u64 = o => h.base + Number(dv.getBigUint64(o, true)), levels = dv.getUint16(0, true), count = u32(4), runs = u32(12), out = [], last = [], more = h.split ? 1 : 0, S0 = 16 + 4 * more, at = { fine: u64(16), class: more && u64(24), style: u64(24 + 8 * more), cold: u64(32 + 8 * more) }, run = new Map(); let o = 40 + 8 * more; for (let q = 0; q < runs; q++, o += 12) run.set(u32(o), u64(o + 4));
  const kidsOf = nd => { const r = []; for (let c = 0; c < 8; c++) if (nd.mask >> c & 1) r.push({ x: nd.x * 2 + (c & 1), y: nd.y * 2 + (c >> 1 & 1), z: nd.z * 2 + (c >> 2 & 1), parent: nd }); return r; };
  let now = owner ? kidsOf(owner) : [{ x: 0, y: 0, z: 0, parent: null }], d = owner ? owner.d + 1 : 0;
  for (let l = 0; l < levels; l++, d++) { const lb = lowBits(h, d), next = [];
    for (const key of now) { const S = page[o + 1], segLen = [], step = [], cnt = []; let n = 0; for (let q = 0; q < S; q++) { const e = o + S0 + 8 * q, c = u32(e) >>> 8; step.push(page[e]); cnt.push(c); segLen.push(u32(e + 4)); n += c; }
      const by = dv.getUint16(o + 6, true), grid = by && lb ? [0, 1, 2].map(a => { const i = by >> 5 * a & 31, q = i ? h.info.steps?.[i - 1] : [1, 0]; if (!q) throw new Error('damaged index page'); return coarse(nodeOrigin(h, { ...key, d }, a), lb, ...q); }) : null, bit = grid ? grid[0].bits + grid[1].bits + grid[2].bits : 3 * lb;
      const nd = { id: h.known.length + out.length, tree, d, ...key, n, lb, grid, bit, cub: page[o + 5] & 1, ax: page[o + 5] >> 1, step, count: cnt, seg: [], segLen, fineLen: h.checked ? cnt.reduce((a, c) => { const l = fineLen(c, bit); return a + l + tail(h, l); }, 0) : fineLen(n, bit), classLen: more && u32(o + 8), styleLen: u32(o + 8 + 4 * more), coldLen: u32(o + 12 + 4 * more), mask: page[o], spacing: 2 ** (page[o + 4] / 8), zlo: page[o + 2] / 255, zhi: page[o + 3] / 255, kids: [], page: null };
      if (h.known.length + out.length >= h.nodes) throw new Error('the file is damaged: it does not have as many nodes as its header says'); // before they fill the memory (#223)
      if (nd.parent && nd.parent !== owner) nd.parent.kids.push(nd); out.push(nd); o += S0 + 8 * S; if (nd.mask) { if (l === levels - 1) last.push(nd); else next.push(...kidsOf(nd)); } }
    now = next; } if (out.length !== count) throw new Error('index page does not match its parent');
  for (const nd of curveOrder(out)) { nd.step.forEach((k, i) => { const a = run.get(k); nd.seg.push(a); run.set(k, a + nd.segLen[i] + tail(h, nd.segLen[i])); }); for (const r of ['fine', 'class', 'style', 'cold']) { nd[r] = at[r]; at[r] += nd[r + 'Len'] + (r === 'fine' ? 0 : tail(h, nd[r + 'Len'])); /* fine: its checksums are in its length */ } }
  for (const nd of last) { nd.page = { off: u64(o), len: u32(o + 8), raw: u32(o + 12), crc: h.checked ? u32(o + 16) : null }; o += h.checked ? 20 : 16; }
  // added only now that the whole page is read: a page that could not be read leaves nothing behind, and can be read again (#277)
  for (const nd of out) { h.known.push(nd); if (nd.parent && nd.parent === owner) owner.kids.push(nd); }
  if (owner) owner.page = null; return out;
}
