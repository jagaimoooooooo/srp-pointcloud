// COPC -> SRP v0.3 draft converter (reference prototype, in-memory).
// usage: node convert.mjs a.copc.laz [b.laz ...] out.srp [--no-overlap] [--box=minx,miny,maxx,maxy] [--dump=dir]
import fs from 'fs'; import zlib from 'zlib'; import { Copc, Las } from 'copc';
import * as F from './format.mjs';
const args = process.argv.slice(2), opt = args.filter(a => a.startsWith('--')), files = args.filter(a => !a.startsWith('--')), outp = files.pop(), OVERLAP = !opt.includes('--no-overlap');
if (!files.length) { console.log('usage: node convert.mjs a.copc.laz [b.laz ...] out.srp [--no-overlap] [--box=minx,miny,maxx,maxy]'); process.exit(1); }
const GRID = 7, LEAF = 20000, TINY = 1000, JUDGE = 9; // 128^3 cells per node, leaf size, merge tiny children, overlap test cell = 2^9 units
const K = await F.createCodec(fs.readFileSync(new URL('codec.wasm', import.meta.url))), T0 = performance.now(); const log = (...a) => console.log(((performance.now() - T0) / 1e3).toFixed(1) + 's', ...a);

// 1. read every point record as is (PDRF 7, 36 bytes; COPC, LAZ or LAS)
async function read(path) {
  let cp = null; try { cp = await Copc.create(path); } catch { }
  const raw = cp ? null : fs.readFileSync(path), H = cp ? cp.header : Las.Header.parse(raw); if (H.pointDataRecordFormat !== 7 || H.pointDataRecordLength !== 36) throw new Error(path + ': prototype handles PDRF 7 without extra bytes only');
  if (!cp) return { H, wkt: null, rec: Buffer.from(raw[104] & 128 ? await Las.PointData.decompressFile(raw) : raw.subarray(H.pointDataOffset, H.pointDataOffset + H.pointCount * 36)) };
  const rec = Buffer.allocUnsafe(H.pointCount * 36), pages = [cp.info.rootHierarchyPage]; let at = 0;
  while (pages.length) { const h = await Copc.loadHierarchyPage(path, pages.pop()); pages.push(...Object.values(h.pages)); for (const n of Object.values(h.nodes)) if (n.pointCount) { const b = await Copc.loadPointDataBuffer(path, H, n); rec.set(b, at); at += b.length; } }
  return { H, wkt: cp.wkt, rec };
}
const inputs = []; for (const f of files) inputs.push(await read(f));
const H = inputs[0].H, c = { wkt: inputs[0].wkt }, RL = 36; let N = 0, rec = inputs.length === 1 ? inputs[0].rec : Buffer.concat(inputs.map(i => i.rec)); const fileOf = new Uint8Array(rec.length / RL);
inputs.forEach((q, f) => { const n = q.rec.length / RL; fileOf.fill(f, N, N + n);
  if (f) for (let a = 0; a < 3; a++) { // several sources: move them onto the first file's integer grid, or refuse if that would round anything
    const k = q.H.scale[a] / H.scale[a], d = (q.H.offset[a] - H.offset[a]) / H.scale[a], K1 = Math.round(k), D1 = Math.round(d); if (Math.abs(k - K1) > 1e-9 || Math.abs(d - D1) > 1e-4 || !K1) throw new Error(`${files[f]}: coordinate grid does not fit the first file exactly (scale x${k}, shift ${d})`);
    if (K1 !== 1 || D1) for (let i = N; i < N + n; i++) rec.writeInt32LE(rec.readInt32LE(i * RL + 4 * a) * K1 + D1, i * RL + 4 * a); }
  N += n; q.rec = null; });
const box = opt.find(o => o.startsWith('--box='))?.slice(6).split(',').map(Number), dump = opt.find(o => o.startsWith('--dump='))?.slice(7);
if (box) { const lim = box.map((v, i) => Math.round((v - H.offset[i % 2]) / H.scale[i % 2])); let w = 0; for (let i = 0; i < N; i++) { const o = i * RL, x = rec.readInt32LE(o), y = rec.readInt32LE(o + 4); if (x >= lim[0] && y >= lim[1] && x < lim[2] && y < lim[3]) { rec.copy(rec, w, o, o + RL); fileOf[w / RL] = fileOf[i]; w += RL; } } N = w / RL; rec = rec.subarray(0, w); }
log('read', N, 'points');
const X = new Int32Array(N), Y = new Int32Array(N), Z = new Int32Array(N), hash = new Uint32Array(N);
const mn = [2 ** 31, 2 ** 31, 2 ** 31], mx = [-(2 ** 31), -(2 ** 31), -(2 ** 31)];
for (let i = 0; i < N; i++) { const o = i * RL, x = X[i] = rec.readInt32LE(o), y = Y[i] = rec.readInt32LE(o + 4), z = Z[i] = rec.readInt32LE(o + 8);
  if (x < mn[0]) mn[0] = x; if (x > mx[0]) mx[0] = x; if (y < mn[1]) mn[1] = y; if (y > mx[1]) mx[1] = y; if (z < mn[2]) mn[2] = z; if (z > mx[2]) mx[2] = z;
  hash[i] = Math.imul(Math.imul(i ^ i >>> 15, 0x2c1b3c6d) ^ i >>> 12, 0x297a2d39) >>> 0; }
const R = Math.max(GRID + 1, Math.ceil(Math.log2(Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) + 1))); // root cube = 2^R integer units

// 2. overlap: inside each 3D test cell keep one strip as "primary" - the densest, or among strips of similar density the one closest to nadir -, send the rest to a second layer (nothing is dropped)
const layerOf = new Uint8Array(N); let layers = 1;
if (OVERLAP) {
  const srcs = new Map(), si = new Uint8Array(N); for (let i = 0; i < N; i++) { const s = fileOf[i] * 65536 + rec.readUInt16LE(i * RL + 20); if (!srcs.has(s)) srcs.set(s, srcs.size); si[i] = srcs.get(s); }
  const S = srcs.size, id = new Map(), cell = new Int32Array(N), W = 2 ** (R - JUDGE);
  for (let i = 0; i < N; i++) { const k = ((X[i] - mn[0]) >> JUDGE) + W * (((Y[i] - mn[1]) >> JUDGE) + W * ((Z[i] - mn[2]) >> JUDGE)); let v = id.get(k); if (v === undefined) id.set(k, v = id.size); cell[i] = v; }
  const cnt = new Uint16Array(id.size * S), ang = new Float32Array(id.size * S);
  for (let i = 0; i < N; i++) { const j = cell[i] * S + si[i]; cnt[j]++; ang[j] += Math.abs(rec.readInt16LE(i * RL + 18)); }
  const best = new Uint8Array(id.size);
  for (let k = 0; k < id.size; k++) { let m = 0, b = 0, ba = 1e9; for (let s = 0; s < S; s++) m = Math.max(m, cnt[k * S + s]);
    for (let s = 0; s < S; s++) { const n = cnt[k * S + s]; if (n && n * 2 >= m && ang[k * S + s] / n < ba) { ba = ang[k * S + s] / n; b = s; } } best[k] = b; }
  for (let i = 0; i < N; i++) if (si[i] !== best[cell[i]]) layerOf[i] = 1; layers = 2;
}
log('layers', layers, 'overlap points', layerOf.reduce((a, b) => a + b, 0));

// 3. additive octree: every point lives in exactly one node
const stamp = new Int32Array(2 ** (3 * GRID)), cellIdx = new Int32Array(2 ** (3 * GRID)); let tick = 0;
function build(layer, d, x, y, z, idx, out) {
  const node = { layer, d, x, y, z, mask: 0, idx: null }; out.push(node);
  if (idx.length <= LEAF || d >= R - GRID) { node.idx = idx; return node; }
  const s = R - d, cs = s - GRID, ox = mn[0] + x * 2 ** s, oy = mn[1] + y * 2 ** s, oz = mn[2] + z * 2 ** s, m = (1 << GRID) - 1; tick++;
  for (const i of idx) { const k = ((X[i] - ox) >> cs & m) | ((Y[i] - oy) >> cs & m) << GRID | ((Z[i] - oz) >> cs & m) << 2 * GRID;
    if (stamp[k] !== tick) { stamp[k] = tick; cellIdx[k] = i; } else if (hash[i] < hash[cellIdx[k]]) cellIdx[k] = i; }
  const keep = [], ch = Array.from({ length: 8 }, () => []);
  for (const i of idx) { const k = ((X[i] - ox) >> cs & m) | ((Y[i] - oy) >> cs & m) << GRID | ((Z[i] - oz) >> cs & m) << 2 * GRID;
    if (cellIdx[k] === i) keep.push(i); else ch[(X[i] - ox) >> (s - 1) & 1 | ((Y[i] - oy) >> (s - 1) & 1) << 1 | ((Z[i] - oz) >> (s - 1) & 1) << 2].push(i); }
  ch.forEach((a, c) => { if (!a.length) return; if (a.length < TINY) { for (const i of a) keep.push(i); return; } node.mask |= 1 << c; build(layer, d + 1, x * 2 + (c & 1), y * 2 + (c >> 1 & 1), z * 2 + (c >> 2), Uint32Array.from(a), out); });
  node.idx = Uint32Array.from(keep); return node;
}
const all = [];
for (let l = 0; l < layers; l++) { let n = 0; for (let i = 0; i < N; i++) if (layerOf[i] === l) n++; const a = new Uint32Array(n); n = 0; for (let i = 0; i < N; i++) if (layerOf[i] === l) a[n++] = i; build(l, 0, 0, 0, 0, a, all); }
const D = 1 + Math.max(...all.map(n => n.d));
// breadth-first with children in octant order == level-major + Morton inside a level
const ord = Array.from({ length: layers }, () => Array.from({ length: D }, () => []));
{ const key = n => `${n.layer}/${n.d}/${n.x}/${n.y}/${n.z}`, by = new Map(all.map(n => [key(n), n]));
  for (let l = 0; l < layers; l++) { let cur = [by.get(`${l}/0/0/0/0`)]; for (let d = 0; d < D; d++) { ord[l][d] = cur; const nx = []; for (const n of cur) for (let c = 0; c < 8; c++) if (n.mask >> c & 1) nx.push(by.get(`${l}/${d + 1}/${n.x * 2 + (c & 1)}/${n.y * 2 + (c >> 1 & 1)}/${n.z * 2 + (c >> 2)}`)); cur = nx; } } }
log('tree', all.length, 'nodes', D, 'levels');

// 4. encode chunks
const HI = 10, sp = new Uint32Array(1024); for (let i = 0; i < 1024; i++) for (let b = 0; b < 10; b++) if (i >> b & 1) sp[i] |= 1 << 3 * b;
const pack = b => zlib.deflateRawSync(b, { level: 9 }), EMPTY = Buffer.alloc(0), PARTS = ['a', 'b', 'c', 'fine', 'style', 'cold'], hist = new Float64Array(104 * 64);
if (R - HI > 10) throw new Error('prototype keeps at most 10 low bits per axis');
function segments(node, fn) { const n = node.n; for (let s = 0; s < 3; s++) { const m = F.segCount(n, s), [M, C, tok, raw] = K.plan(K.start, 4 * n, 4 * n, 8 * m, 8 * m + 16); if (!m) continue; K.u32(M, n).set(node.M); K.u32(C, n).set(node.C); const r = K.X.model(n, s, M, C, tok, raw); fn(m, tok, raw, r, s); } }
function encode(node) {
  const idx = node.idx, n = idx.length; node.n = n; if (!n) { for (const k of PARTS) node[k] = EMPTY; node.seq = idx; node.M = node.C = new Uint32Array(0); return; }
  const s = R - node.d, lb = Math.max(0, s - HI), o3 = [mn[0] + node.x * 2 ** s, mn[1] + node.y * 2 ** s, mn[2] + node.z * 2 ** s], low = (1 << lb) - 1;
  const key = new Uint32Array(n); for (let j = 0; j < n; j++) { const i = idx[j]; key[j] = sp[(X[i] - o3[0]) >> lb] | sp[(Y[i] - o3[1]) >> lb] << 1 | sp[(Z[i] - o3[2]) >> lb] << 2; }
  let p = Uint32Array.from({ length: n }, (_, j) => j), q = new Uint32Array(n); const cn = new Uint32Array(1025);
  for (const sh of [0, 10, 20]) { cn.fill(0); for (let j = 0; j < n; j++) cn[(key[j] >>> sh & 1023) + 1]++; for (let j = 0; j < 1024; j++) cn[j + 1] += cn[j]; for (let j = 0; j < n; j++) { const t = p[j]; q[cn[key[t] >>> sh & 1023]++] = t; } [p, q] = [q, p]; }
  const seq = node.seq = p.map(j => idx[j]);
  const f = Buffer.alloc(F.fineLen(n, lb)); let bit = 0; const put = v => { for (let t = 0; t < lb; t++, bit++) if (v >> t & 1) f[bit >> 3] |= 1 << (bit & 7); };
  node.M = new Uint32Array(n); node.C = new Uint32Array(n);
  for (let j = 0; j < n; j++) { const i = seq[j], o = i * RL, G = rec[o + 33]; node.M[j] = key[p[j]]; node.C[j] = G | (rec[o + 31] - G & 255) << 8 | (rec[o + 35] - G & 255) << 16; if (lb) { put(X[i] - o3[0] & low); put(Y[i] - o3[1] & low); put(Z[i] - o3[2] & low); } }
  node.fine = f; segments(node, (m, tok) => { for (const t of K.u16(tok, 4 * m)) hist[t]++; });
  const st = Buffer.alloc(4 * n), cd = Buffer.alloc(F.COLD_W * n); // style: intensity(2), class, source low | cold: the other 17 bytes of the record
  const S = [12, 13, 16, 20], C = [14, 15, 17, 21, 18, 19, 22, 23, 24, 25, 26, 27, 28, 29, 30, 32, 34], ps = new Uint8Array(4), pc = new Uint8Array(F.COLD_W);
  for (let j = 0; j < n; j++) { const o = seq[j] * RL; S.forEach((t, k) => { const v = rec[o + t]; st[k * n + j] = v - ps[k]; ps[k] = v; }); for (let k = 0; k < F.COLD_W; k++) { const v = rec[o + C[k]]; cd[k * n + j] = v ^ pc[k]; pc[k] = v; } }
  node.style = pack(st); node.cold = pack(cd);
}
for (const n of all) encode(n); log('modelled');
// one static model per file: 104 contexts, probabilities scaled to 2048
const freq = new Uint16Array(104 * 64);
for (let x = 0; x < 104; x++) { const h = hist.subarray(x * 64, x * 64 + 64), sum = h.reduce((a, b) => a + b, 0); if (!sum) continue; const f = freq.subarray(x * 64, x * 64 + 64); let left = 2048; h.forEach((v, k) => { if (v) { f[k] = Math.max(1, Math.round(v / sum * 2048)); left -= f[k]; } });
  while (left) { let best = -1, gain = -Infinity; for (let k = 0; k < 64; k++) { if (!h[k] || left < 0 && f[k] < 2) continue; const g = left > 0 ? h[k] * Math.log2((f[k] + 1) / f[k]) : h[k] * Math.log2((f[k] - 1) / f[k]); if (g > gain) { gain = g; best = k; } } f[best] += Math.sign(left); left -= Math.sign(left); } }
for (const n of all) if (n.n) { segments(n, (m, tok, raw, r, s) => { const [q, cum, sc, out] = K.plan(raw + r + 16 & ~15, F.MODEL, F.MODEL, 8 * m, 8 * m + 64); K.u16(q, F.MODEL / 2).set(freq); const w = K.X.encode(m, tok, q, cum, sc, out); if (w < 0) throw new Error('model misses a symbol'); n[PARTS[s]] = Buffer.concat([K.u8(out, w), K.u8(raw, r)]); }); for (const k of 'abc') n[k] ??= EMPTY; n.M = n.C = null; }
log('encoded');

// 5. lay out: header | directory | core | fine | style | cold | metadata; inside every region: level, layer, Morton
const nodes = [], runs = []; for (let l = 0; l < layers; l++) for (let d = 0; d < D; d++) { runs.push({ l, d, first: nodes.length, list: ord[l][d] }); nodes.push(...ord[l][d]); }
const phys = []; for (let d = 0; d < D; d++) for (let l = 0; l < layers; l++) phys.push(runs[l * D + d]);
const size = { core: 0 }; for (const r of phys) { r.off = {}; for (const k of 'abc') { r.off[k] = size.core; for (const n of r.list) size.core += n[k].length; } }
for (const k of ['fine', 'style', 'cold']) { let o = 0; for (const r of phys) { r.off[k] = o; for (const n of r.list) o += n[k].length; } size[k] = o; } const REG = ['core', 'fine', 'style', 'cold'], regOf = k => k.length === 1 ? 'core' : k;
const dirRaw = layers * F.LAYER_REC + runs.length * F.LEVEL_REC + nodes.length * F.NODE_REC + F.MODEL, start = {};
let dir, off = 0, dirUsed = 0;
for (let pass = 0, len = 0; pass < 8; pass++) { // region offsets depend on the compressed directory length: iterate until stable
  off = F.HEADER + len; for (const k of REG) { start[k] = off; off += size[k]; }
  const b = Buffer.alloc(dirRaw); let q = 0;
  ['primary', 'overlap'].slice(0, layers).forEach((s, l) => { b[q] = l; b.write(s, q + 16); q += F.LAYER_REC; });
  for (const r of runs) { b.writeUInt32LE(r.list.length, q); b.writeUInt32LE(r.first, q + 4); b.writeBigUInt64LE(BigInt(r.list.reduce((s, n) => s + n.n, 0)), q + 8); PARTS.forEach((k, j) => b.writeBigUInt64LE(BigInt(start[regOf(k)] + r.off[k]), q + 16 + 8 * j)); q += F.LEVEL_REC; }
  for (const n of nodes) { b.writeUInt32LE(n.n, q); ['a', 'b', 'c', 'style', 'cold'].forEach((k, j) => b.writeUInt32LE(n[k].length, q + 4 + 4 * j)); b[q + 24] = n.mask; q += F.NODE_REC; }
  Buffer.from(freq.buffer).copy(b, q);
  dir = pack(b); dirUsed = dir.length; if (dir.length <= len) { dir = Buffer.concat([dir, Buffer.alloc(len - dir.length)]); break; } len = dir.length + 16;
}
const meta = Buffer.from(JSON.stringify({ wkt: c.wkt, las: H })), h = Buffer.alloc(F.HEADER), u64 = (v, o) => h.writeBigUInt64LE(BigInt(v), o);
h.writeUInt32LE(F.MAGIC, 0); h[5] = 3; h[6] = 2; u64(N, 8); h.writeUInt32LE(nodes.length, 16); h.writeUInt16LE(layers, 20); h.writeUInt16LE(D, 22);
H.scale.forEach((v, i) => h.writeDoubleLE(v, 24 + 8 * i)); H.offset.forEach((v, i) => h.writeDoubleLE(v, 48 + 8 * i)); mn.forEach((v, i) => { h.writeInt32LE(v, 72 + 4 * i); h.writeInt32LE(v, 160 + 4 * i); h.writeInt32LE(mx[i], 172 + 4 * i); });
h[84] = R; h[85] = GRID; h[86] = HI; u64(F.HEADER, 88); h.writeUInt32LE(dirUsed, 96); h.writeUInt32LE(dirRaw, 100); u64(start.core + ['a', 'b', 'c'].reduce((s, k) => s + ord[0][0][0][k].length, 0), 104);
REG.forEach((k, j) => u64(start[k], 112 + 8 * j)); u64(off, 144); u64(off + meta.length, 152);
const fd = fs.openSync(outp, 'w'); fs.writeSync(fd, h); fs.writeSync(fd, dir); const out = (r, k) => { for (const n of r.list) if (n[k].length) fs.writeSync(fd, n[k]); }; for (const r of phys) for (const k of 'abc') out(r, k); for (const k of ['fine', 'style', 'cold']) for (const r of phys) out(r, k); fs.writeSync(fd, meta); fs.closeSync(fd);
log('wrote', off + meta.length, 'bytes', JSON.stringify(size), 'directory', dir.length, 'B/pt', REG.map(k => k + ' ' + (size[k] / N).toFixed(3)).join(', '));
if (dump) { fs.mkdirSync(dump, { recursive: true }); const w = fs.openSync(dump + '/rec.bin', 'w'); const js = []; for (const n of nodes) { const b = Buffer.alloc(n.n * RL); n.seq.forEach((i, j) => rec.copy(b, j * RL, i * RL, i * RL + RL)); if (b.length) fs.writeSync(w, b); js.push([n.layer, n.d, n.x, n.y, n.z, n.n, n.mask]); } fs.closeSync(w); fs.writeFileSync(dump + '/nodes.json', JSON.stringify({ root: mn, max: mx, R, scale: H.scale, offset: H.offset, nodes: js })); }
