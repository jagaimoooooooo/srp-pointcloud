// LAS / LAZ / COPC -> SRP v0.4 draft converter (reference prototype, works in memory)
import fs from 'fs'; import zlib from 'zlib'; import { Copc, Las } from 'copc'; import * as F from './format.mjs';
const args = process.argv.slice(2), opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, ...v] = a.slice(2).split('='); return [k, v.length ? v.join('=') : true]; })), list = args.filter(a => !a.startsWith('--')), outp = list.pop();
if (!list.length) { console.log(`usage: node convert.mjs a.laz[,b.laz] [name=c.laz ...] out.srp
  files joined by "," form one survey; every further argument is a separate layer, e.g. 2019=old.laz 2024=new.laz
  --segments=3|5  steps inside a node    --page=N  nodes per index page (default 4096)
  --no-overlap    keep overlapping strips in one tree    --box=minx,miny,maxx,maxy    --dump=dir`); process.exit(1); }
const GRID = 7, HI = 10, LEAF = 20000, TINY = 1000, PAGE = +(opt.page || 4096), CUTN = +(opt.segments || 3), CUT = F.CUTS[CUTN], S = CUT.length, OVERLAP = !opt['no-overlap'];
const K = await F.createCodec(fs.readFileSync(new URL('codec.wasm', import.meta.url))), T0 = performance.now(), log = (...a) => console.log(((performance.now() - T0) / 1e3).toFixed(1) + 's', ...a);
const deflate = b => zlib.deflateRawSync(b, { level: 9, memLevel: 9 }), EMPTY = Buffer.alloc(0);

// ---------- 1. read every point record untouched, and the original header, VLRs and EVLRs
const slice = (p, a, b) => { const fd = fs.openSync(p, 'r'), o = Buffer.alloc(b - a); fs.readSync(fd, o, 0, b - a, a); fs.closeSync(fd); return o; };
async function read(path) {
  const size = fs.statSync(path).size, H = Las.Header.parse(slice(path, 0, 375)), pf = H.pointDataRecordFormat & 63, RL = H.pointDataRecordLength, head = slice(path, 0, H.pointDataOffset), evlr = H.evlrCount ? slice(path, Number(H.evlrOffset), size) : EMPTY; let cp = null, rec; try { cp = await Copc.create(path); } catch { }
  if (cp) { rec = Buffer.allocUnsafe(H.pointCount * RL); const pages = [cp.info.rootHierarchyPage]; let at = 0; while (pages.length) { const h = await Copc.loadHierarchyPage(path, pages.pop()); pages.push(...Object.values(h.pages)); for (const n of Object.values(h.nodes)) if (n.pointCount) { const b = await Copc.loadPointDataBuffer(path, cp.header, n); rec.set(b, at); at += b.length; } } }
  else { const raw = fs.readFileSync(path); rec = Buffer.from(head[104] & 128 ? await Las.PointData.decompressFile(raw) : raw.subarray(H.pointDataOffset, H.pointDataOffset + H.pointCount * RL)); }
  let wkt = cp?.wkt || null; if (!wkt) { let o = head.readUInt16LE(94); for (let i = head.readUInt32LE(100); i && o + 54 <= head.length; i--) { const l = head.readUInt16LE(o + 20); if (head.toString('latin1', o + 2, o + 18).startsWith('LASF_Projection') && head.readUInt16LE(o + 18) === 2112) wkt = head.toString('utf8', o + 54, o + 54 + l).replace(/\0+$/, ''); o += 54 + l; } }
  return { path, H, pf, RL, head, evlr, rec, wkt };
}
const surveys = list.map((a, i) => { const m = /^([^=/\\]+)=(.+)$/.exec(a); return { name: m ? m[1] : list.length > 1 ? `layer ${i + 1}` : 'points', files: (m ? m[2] : a).split(',') }; }), inputs = [];
for (const [s, v] of surveys.entries()) for (const f of v.files) { const q = await read(f); q.survey = s; inputs.push(q); }
const { H, pf, RL } = inputs[0]; for (const q of inputs) if (q.pf !== pf || q.RL !== RL) throw new Error(`${q.path}: point format ${q.pf} (${q.RL} bytes) differs from ${pf} (${RL} bytes). Convert the inputs to one point format first`);
let N = 0, rec = inputs.length === 1 ? inputs[0].rec : Buffer.concat(inputs.map(q => q.rec)), fileOf = new Uint8Array(rec.length / RL);
inputs.forEach((q, f) => { const n = q.rec.length / RL; fileOf.fill(f, N, N + n); q.k = [1, 1, 1]; q.d = [0, 0, 0];
  for (let a = 0; a < 3; a++) { // move every source onto the first file's integer grid, or refuse if that would round anything
    const k = q.H.scale[a] / H.scale[a], d = (q.H.offset[a] - H.offset[a]) / H.scale[a], K1 = Math.round(k), D1 = Math.round(d); if (!K1 || Math.abs(k - K1) > 1e-9 || Math.abs(d - D1) > 1e-4) throw new Error(`${q.path}: its coordinate grid does not fit the first file exactly (scale x${k}, shift ${d}); converting would round coordinates`);
    q.k[a] = K1; q.d[a] = D1; if (K1 !== 1 || D1) for (let i = N; i < N + n; i++) { const v = rec.readInt32LE(i * RL + 4 * a) * K1 + D1; if (v !== (v | 0)) throw new Error(q.path + ': coordinates leave the 32-bit range of the first file'); rec.writeInt32LE(v, i * RL + 4 * a); } }
  N += n; q.rec = null; });
if (opt.box) { const lim = opt.box.split(',').map((v, i) => Math.round((v - H.offset[i % 2]) / H.scale[i % 2])); let w = 0; for (let i = 0; i < N; i++) { const o = i * RL, x = rec.readInt32LE(o), y = rec.readInt32LE(o + 4); if (x >= lim[0] && y >= lim[1] && x < lim[2] && y < lim[3]) { rec.copy(rec, w * RL, o, o + RL); fileOf[w++] = fileOf[i]; } } N = w; rec = rec.subarray(0, w * RL); }
log('read', N, 'points, LAS point format', pf);

// ---------- 2. what is in a record: XYZ and colour go to core, the rest becomes columns
const old = pf < 6, LEN = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67][pf], RGB = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 }[pf], WAVE = { 4: 28, 5: 34, 9: 30, 10: 38 }[pf], ANG = old ? 16 : 18, SRC = old ? 18 : 20, fields = [], add = (region, name, offset, width) => fields.push({ name, offset, width, region });
add('style', 'source', SRC, 2); if (inputs.length > 1) add('style', 'file', -1, 1);
let color; if (RGB) { let top = 0; for (let i = 0; i < N; i++) for (let k = 0; k < 6; k += 2) top |= rec[i * RL + RGB + k + 1]; const hi = top ? 1 : 0; color = { from: 'rgb', bytes: [0, 2, 4].map(k => RGB + k + hi) }; add('style', 'intensity', 12, 2); }
else { let or = 0; for (let i = 0; i < N; i++) or |= rec.readUInt16LE(i * RL + 12); const shift = Math.max(0, 32 - Math.clz32(or) - 8), exact = (or & (1 << shift) - 1) === 0; color = { from: 'intensity', shift, exact }; if (!exact) add('style', 'intensity', 12, 2); }
if (old) { add('style', 'class', 15, 1); add('cold', 'returns', 14, 1); add('cold', 'angle', 16, 1); add('cold', 'user', 17, 1); if (pf !== 0 && pf !== 2) add('cold', 'gps', 20, 8); }
else { add('style', 'class', 16, 1); add('cold', 'returns', 14, 1); add('cold', 'flags', 15, 1); add('cold', 'user', 17, 1); add('cold', 'angle', 18, 2); add('cold', 'gps', 22, 8); }
if (RGB) ['red', 'green', 'blue'].forEach((c, k) => add('cold', c + '_rest', RGB + 2 * k + (color.bytes[0] === RGB ? 1 : 0), 1)); if (pf === 8 || pf === 10) add('cold', 'nir', 36, 2);
if (WAVE) [['wave_index', 0, 1], ['wave_offset', 1, 8], ['wave_size', 9, 4], ['wave_location', 13, 4], ['wave_x', 17, 4], ['wave_y', 21, 4], ['wave_z', 25, 4]].forEach(([n, o, w]) => add('cold', n, WAVE + o, w)); for (let i = LEN; i < RL; i++) add('cold', 'extra_' + (i - LEN), i, 1);
const column = (f, seq) => { const n = seq.length, w = f.width, o = new Uint8Array(n * w); if (f.offset < 0) { for (let j = 0; j < n; j++) o[j] = fileOf[seq[j]]; return o; } for (let j = 0; j < n; j++) { const p = seq[j] * RL + f.offset; for (let k = 0; k < w; k++) o[j * w + k] = rec[p + k]; } return o; };

const X = new Int32Array(N), Y = new Int32Array(N), Z = new Int32Array(N), hash = new Uint32Array(N), mn = [1 / 0, 1 / 0, 1 / 0], mx = [-1 / 0, -1 / 0, -1 / 0];
for (let i = 0; i < N; i++) { const o = i * RL, x = X[i] = rec.readInt32LE(o), y = Y[i] = rec.readInt32LE(o + 4), z = Z[i] = rec.readInt32LE(o + 8); if (x < mn[0]) mn[0] = x; if (x > mx[0]) mx[0] = x; if (y < mn[1]) mn[1] = y; if (y > mx[1]) mx[1] = y; if (z < mn[2]) mn[2] = z; if (z > mx[2]) mx[2] = z; hash[i] = Math.imul(Math.imul(i ^ i >>> 15, 0x2c1b3c6d) ^ i >>> 12, 0x297a2d39) >>> 0; }
const R = Math.max(GRID + 1, Math.ceil(Math.log2(Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) + 1))); // root cube = 2^R integer units

// ---------- 3. overlap: in every small cube of a survey one strip is primary - the densest, or among strips of similar density
// the one seen most from above. The other points move to a second tree; nothing is dropped
const treeOf = new Uint8Array(N); for (let i = 0; i < N; i++) treeOf[i] = 2 * inputs[fileOf[i]].survey;
if (OVERLAP) { const J = Math.max(0, Math.min(R - 1, Math.round(Math.log2(4 * Math.sqrt((mx[0] - mn[0] + 1) * (mx[1] - mn[1] + 1) / N))))), W = 2 ** (R - J), id = new Map(), cell = new Uint32Array(N), srcs = new Map(), si = new Uint16Array(N);
  for (let i = 0; i < N; i++) { const s = fileOf[i] * 65536 + rec.readUInt16LE(i * RL + SRC); let q = srcs.get(s); if (q === undefined) srcs.set(s, q = srcs.size); si[i] = q; const k = ((X[i] - mn[0]) >>> J) + W * (((Y[i] - mn[1]) >>> J) + W * (((Z[i] - mn[2]) >>> J) + W * (treeOf[i] / 2))); let v = id.get(k); if (v === undefined) id.set(k, v = id.size); cell[i] = v; }
  const Q = srcs.size, stat = new Map(); if (Q > 1) { for (let i = 0; i < N; i++) { const k = cell[i] * Q + si[i]; let s = stat.get(k); if (!s) stat.set(k, s = [0, 0]); s[0]++; s[1] += Math.abs(old ? rec.readInt8(i * RL + ANG) / 0.006 : rec.readInt16LE(i * RL + ANG)); }
    const top = new Uint32Array(id.size), best = new Int32Array(id.size).fill(-1), ang = new Float64Array(id.size).fill(1 / 0); for (const [k, s] of stat) { const c = Math.floor(k / Q); if (s[0] > top[c]) top[c] = s[0]; } for (const [k, s] of stat) { const c = Math.floor(k / Q); if (s[0] * 2 >= top[c] && s[1] / s[0] < ang[c]) { ang[c] = s[1] / s[0]; best[c] = k % Q; } }
    for (let i = 0; i < N; i++) if (si[i] !== best[cell[i]]) treeOf[i]++; } }

// ---------- 4. additive octree: every point lives in exactly one node
const stamp = new Int32Array(2 ** (3 * GRID)), pick = new Int32Array(2 ** (3 * GRID)); let tick = 0;
function build(d, x, y, z, idx, out) {
  const node = { d, x, y, z, mask: 0, seq: null, kids: [] }; out.push(node); if (idx.length <= LEAF || d >= R - GRID) { node.seq = idx; return node; }
  const s = R - d, cs = s - GRID, ox = mn[0] + x * 2 ** s, oy = mn[1] + y * 2 ** s, oz = mn[2] + z * 2 ** s, m = (1 << GRID) - 1, key = i => (X[i] - ox) >>> cs & m | ((Y[i] - oy) >>> cs & m) << GRID | ((Z[i] - oz) >>> cs & m) << 2 * GRID; tick++;
  for (const i of idx) { const k = key(i); if (stamp[k] !== tick) { stamp[k] = tick; pick[k] = i; } else if (hash[i] < hash[pick[k]]) pick[k] = i; }
  const keep = [], ch = Array.from({ length: 8 }, () => []); for (const i of idx) if (pick[key(i)] === i) keep.push(i); else ch[(X[i] - ox) >>> s - 1 & 1 | ((Y[i] - oy) >>> s - 1 & 1) << 1 | ((Z[i] - oz) >>> s - 1 & 1) << 2].push(i);
  ch.forEach((a, c) => { if (!a.length) return; if (a.length < TINY) { for (const i of a) keep.push(i); return; } node.mask |= 1 << c; node.kids.push(build(d + 1, x * 2 + (c & 1), y * 2 + (c >> 1 & 1), z * 2 + (c >> 2), Uint32Array.from(a), out)); }); node.seq = Uint32Array.from(keep); return node; }
const trees = []; for (let t = 0; t < 2 * surveys.length; t++) { let n = 0; for (let i = 0; i < N; i++) if (treeOf[i] === t) n++; if (!n) continue; const a = new Uint32Array(n); n = 0; for (let i = 0; i < N; i++) if (treeOf[i] === t) a[n++] = i; const all = [], root = build(0, 0, 0, 0, a, all), levels = []; for (let cur = [root]; cur.length; cur = cur.flatMap(q => q.kids)) levels.push(cur); trees.push({ layer: t >> 1, kind: t & 1 ? 'overlap' : 'primary', points: n, root, levels, count: all.length }); }
const nodes = trees.flatMap(t => t.levels.flat()), D = Math.max(...trees.map(t => t.levels.length)); log('octree', nodes.length, 'nodes,', D, 'levels,', trees.map(t => `${surveys[t.layer].name}/${t.kind} ${t.points}`).join(', '));

// ---------- 5. encode the nodes
const sp = new Uint32Array(1024); for (let i = 0; i < 1024; i++) for (let b = 0; b < 10; b++) if (i >> b & 1) sp[i] |= 1 << 3 * b; const hist = new Float64Array(104 * 64);
const segments = (nd, fn) => CUT.forEach((c, s) => { const n = nd.n, m = F.segCount(n, c); if (!m) return; const [M, C, tok, raw] = K.plan(K.start, 4 * n, 4 * n, 8 * m, 8 * m + 16); K.u32(M, n).set(nd.M); K.u32(C, n).set(nd.C); fn(m, tok, raw, K.X.model(n, ...c, M, C, tok, raw), s); });
for (const nd of nodes) { const idx = nd.seq, n = nd.n = idx.length, s = R - nd.d, lb = Math.max(0, s - HI), o = [mn[0] + nd.x * 2 ** s, mn[1] + nd.y * 2 ** s, mn[2] + nd.z * 2 ** s], low = 2 ** lb - 1, key = new Uint32Array(n);
  for (let j = 0; j < n; j++) { const i = idx[j]; key[j] = sp[(X[i] - o[0]) >>> lb] | sp[(Y[i] - o[1]) >>> lb] << 1 | sp[(Z[i] - o[2]) >>> lb] << 2; }
  let p = Uint32Array.from({ length: n }, (_, j) => j), q = new Uint32Array(n); const cn = new Uint32Array(1025); for (const sh of [0, 10, 20]) { cn.fill(0); for (let j = 0; j < n; j++) cn[(key[j] >>> sh & 1023) + 1]++; for (let j = 0; j < 1024; j++) cn[j + 1] += cn[j]; for (let j = 0; j < n; j++) { const t = p[j]; q[cn[key[t] >>> sh & 1023]++] = t; } [p, q] = [q, p]; }
  const seq = nd.seq = p.map(j => idx[j]); nd.M = new Uint32Array(n); nd.C = new Uint32Array(n); const f = Buffer.alloc(F.fineLen(n, lb)); let bit = 0; const put = v => { for (let t = 0; t < lb; t++, bit++) if (v >>> t & 1) f[bit >> 3] |= 1 << (bit & 7); }; let zl = 1 / 0, zh = -1 / 0; const occ = new Uint8Array(4096); let cells = 0;
  for (let j = 0; j < n; j++) { const i = seq[j], a = i * RL; let r, g, b; if (RGB) { r = rec[a + color.bytes[0]]; g = rec[a + color.bytes[1]]; b = rec[a + color.bytes[2]]; } else r = g = b = rec.readUInt16LE(a + 12) >> color.shift; nd.M[j] = key[p[j]]; nd.C[j] = g | (r - g & 255) << 8 | (b - g & 255) << 16;
    const x = X[i] - o[0], y = Y[i] - o[1], z = Z[i] - o[2]; if (lb) { put(x & low); put(y & low); put(z & low); } if (z < zl) zl = z; if (z > zh) zh = z; const c = s >= 6 ? x >>> s - 6 | (y >>> s - 6) << 6 : 0; if (!occ[c]) { occ[c] = 1; cells++; } }
  nd.fine = f; nd.zlo = Math.floor(zl / 2 ** s * 255); nd.zhi = Math.ceil((zh + 1) / 2 ** s * 255); nd.spacing = Math.max(0, Math.min(255, Math.round(8 * Math.log2(Math.sqrt(cells * 4 ** Math.max(0, s - 6) / n)))));
  segments(nd, (m, tok) => { for (const t of K.u16(tok, 4 * m)) hist[t]++; }); }
log('modelled');
const freq = new Uint16Array(104 * 64); // one static probability model per file: 104 contexts, scaled to 2048
for (let x = 0; x < 104; x++) { const h = hist.subarray(x * 64, x * 64 + 64), sum = h.reduce((a, b) => a + b, 0); if (!sum) continue; const f = freq.subarray(x * 64, x * 64 + 64); let left = 2048; h.forEach((v, k) => { if (v) { f[k] = Math.max(1, Math.round(v / sum * 2048)); left -= f[k]; } });
  while (left) { let best = -1, gain = -1 / 0; for (let k = 0; k < 64; k++) { if (!h[k] || left < 0 && f[k] < 2) continue; const g = h[k] * Math.log2((f[k] + Math.sign(left)) / f[k]); if (g > gain) { gain = g; best = k; } } f[best] += Math.sign(left); left -= Math.sign(left); } }
const sourceOf = nd => nd.seq.reduce((a, i, j) => (a[j] = rec.readUInt16LE(i * RL + SRC), a), new Array(nd.n));
function region(nd, r, g) { // each column of each node gets whichever of the four methods is smallest
  const list = fields.filter(f => f.region === r), head = Buffer.alloc(4 * list.length), parts = [head]; list.forEach((f, q) => { const n = nd.n, w = f.width, col = column(f, nd.seq); let same = true; for (let i = w; same && i < n * w; i++) same = col[i] === col[i - w]; let kind = 0, method = 0, best = Buffer.from(col.subarray(0, w));
    if (!same) { best = null; for (let m = 0; m < 4; m++) { if (f.name === 'source' && m > 1) break; const raw = F.encodeColumn(col, n, w, m, g), z = deflate(raw); if (!best || z.length < best.length) { best = z; kind = 1; method = m; } } if (best.length >= n * w) { best = Buffer.from(F.encodeColumn(col, n, w, 0, g)); kind = 2; method = 0; } }
    head[4 * q] = kind | method << 4; head.writeUIntLE(best.length, 4 * q + 1, 3); parts.push(best); }); return Buffer.concat(parts); }
const crcs = new Uint32Array(nodes.length);
nodes.forEach((nd, q) => { nd.seg = CUT.map(() => EMPTY); segments(nd, (m, tok, raw, r, s) => { const [a, cum, sc, out] = K.plan(raw + r + 16 & ~15, F.MODEL, F.MODEL, 8 * m, 8 * m + 64); K.u16(a, F.MODEL / 2).set(freq); const w = K.X.encode(m, tok, a, cum, sc, out); if (w < 0) throw new Error('model misses a symbol'); nd.seg[s] = Buffer.concat([K.u8(out, w), K.u8(raw, r)]); }); nd.M = nd.C = null;
  const g = F.grouping(sourceOf(nd)); nd.style = region(nd, 'style', g); nd.cold = region(nd, 'cold', g);
  const b = Buffer.allocUnsafe(nd.n * RL); nd.seq.forEach((i, j) => rec.copy(b, j * RL, i * RL, i * RL + RL)); crcs[q] = F.crc32(b); });
log('encoded');

// ---------- 6. lay out: header | directory | core | fine | style | cold | index pages | metadata
const size = { core: 0, fine: 0, style: 0, cold: 0 }; for (const nd of nodes) nd.at = { seg: [] };
for (let d = 0; d < D; d++) for (let s = 0; s < S; s++) for (const t of trees) for (const nd of t.levels[d] || []) { nd.at.seg[s] = size.core; size.core += nd.seg[s].length; }
for (const r of ['fine', 'style', 'cold']) for (let d = 0; d < D; d++) for (const t of trees) for (const nd of t.levels[d] || []) { nd.at[r] = size[r]; size[r] += nd[r].length; }
const info = { format: 'SRP', version: '0.4', pointFormat: pf, recordLength: RL, color, fields, layers: surveys.map(s => ({ name: s.name })), trees: trees.map(t => ({ layer: t.layer, kind: t.kind, points: t.points, nodes: t.count })), wkt: inputs.find(q => q.wkt)?.wkt || null }, json = Buffer.from(JSON.stringify(info));
const start = {}; let dir, used, pages, end; const REC = 4 * S + 16, RUN = 4 + 8 * (S + 3);
function page(first) { // returns the raw page for the levels that fit, writing the pages below it first
  const lv = [first]; let n = first.length; for (; ;) { const nx = lv.at(-1).flatMap(q => q.kids); if (!nx.length || n + nx.length > PAGE) break; lv.push(nx); n += nx.length; }
  const cut = lv.at(-1).filter(q => q.mask), b = Buffer.alloc(12 + RUN * lv.length + REC * n + 16 * cut.length); b.writeUInt16LE(lv.length, 0); b.writeUInt32LE(n, 4); b.writeUInt32LE(cut.length, 8); let o = 12;
  for (const l of lv) { b.writeUInt32LE(l.length, o); o += 4; for (let s = 0; s < S; s++, o += 8) b.writeBigUInt64LE(BigInt(start.core + l[0].at.seg[s]), o); for (const r of ['fine', 'style', 'cold']) { b.writeBigUInt64LE(BigInt(start[r] + l[0].at[r]), o); o += 8; } }
  for (const l of lv) for (const q of l) { b.writeUInt32LE(q.n, o); o += 4; for (const g of q.seg) { b.writeUInt32LE(g.length, o); o += 4; } b.writeUInt32LE(q.style.length, o); b.writeUInt32LE(q.cold.length, o + 4); b[o + 8] = q.mask; b[o + 9] = q.spacing; b[o + 10] = q.zlo; b[o + 11] = q.zhi; o += 12; }
  for (const q of cut) { const raw = page(q.kids), z = deflate(raw); b.writeBigUInt64LE(BigInt(start.pages + pages.size), o); b.writeUInt32LE(z.length, o + 8); b.writeUInt32LE(raw.length, o + 12); o += 16; pages.list.push(z); pages.size += z.length; } return b; }
for (let len = 0, i = 0; ; i++) { if (i > 20) throw new Error('directory size does not settle'); let off = F.HEADER + len; for (const r of F.REGIONS) { start[r] = off; off += size[r]; } start.pages = off; pages = { list: [], size: 0 }; const jl = Buffer.alloc(4); jl.writeUInt32LE(json.length); const parts = [jl, json, Buffer.from(freq.buffer)]; for (const t of trees) { const p = page([t.root]), l = Buffer.alloc(4); l.writeUInt32LE(p.length); parts.push(l, p); }
  const raw = Buffer.concat(parts); dir = deflate(raw); used = [dir.length, raw.length]; end = start.pages + pages.size; if (dir.length <= len) { dir = Buffer.concat([dir, Buffer.alloc(len - dir.length)]); break; } len = dir.length + 24; }
const blocks = [], data = []; let bo = 0; const block = (name, b) => { blocks.push({ name, offset: bo, length: b.length }); data.push(b); bo += b.length; }; block('crc32', Buffer.from(crcs.buffer)); inputs.forEach((q, i) => { block('header ' + i, deflate(q.head)); if (q.evlr.length) block('evlr ' + i, deflate(q.evlr)); });
const mj = Buffer.from(JSON.stringify({ blocks, sources: inputs.map(q => ({ name: q.path.split(/[\\/]/).pop(), layer: q.survey, k: q.k, d: q.d })) })), ml = Buffer.alloc(4); ml.writeUInt32LE(mj.length); const meta = Buffer.concat([ml, mj, ...data]);
const h = Buffer.alloc(F.HEADER), u64 = (v, o) => h.writeBigUInt64LE(BigInt(v), o); h.writeUInt32LE(F.MAGIC, 0); h[5] = 4; h[6] = CUTN; u64(N, 8); u64(nodes.length, 16); H.scale.forEach((v, i) => h.writeDoubleLE(v, 24 + 8 * i)); H.offset.forEach((v, i) => h.writeDoubleLE(v, 48 + 8 * i)); mn.forEach((v, i) => { h.writeInt32LE(v, 72 + 4 * i); h.writeInt32LE(v, 160 + 4 * i); h.writeInt32LE(mx[i], 172 + 4 * i); });
h[84] = R; h[85] = GRID; h[86] = HI; h[87] = D; u64(F.HEADER, 88); h.writeUInt32LE(used[0], 96); h.writeUInt32LE(used[1], 100); u64(start.core + trees[0].root.seg.reduce((s, b) => s + b.length, 0), 104); F.REGIONS.forEach((r, i) => u64(start[r], 112 + 8 * i)); u64(end, 144); u64(end + meta.length, 152); h.writeUInt32LE(F.crc32(dir.subarray(0, used[0])), 184);
const fd = fs.openSync(outp, 'w'); fs.writeSync(fd, h); fs.writeSync(fd, dir); const put = b => { if (b.length) fs.writeSync(fd, b); };
for (let d = 0; d < D; d++) for (let s = 0; s < S; s++) for (const t of trees) for (const nd of t.levels[d] || []) put(nd.seg[s]); for (const r of ['fine', 'style', 'cold']) for (let d = 0; d < D; d++) for (const t of trees) for (const nd of t.levels[d] || []) put(nd[r]); pages.list.forEach(put); put(meta); fs.closeSync(fd);
log('wrote', end + meta.length, 'bytes =', ((end + meta.length) / N).toFixed(3), 'B/pt;', F.REGIONS.map(r => `${r} ${(size[r] / N).toFixed(3)}`).join(', '), `; directory ${used[0]}, index pages ${pages.list.length} (${pages.size} bytes), first read ${start.core + trees[0].root.seg.reduce((s, b) => s + b.length, 0)}`);
if (opt.dump) { fs.mkdirSync(opt.dump, { recursive: true }); const w = fs.openSync(opt.dump + '/rec.bin', 'w'); for (const nd of nodes) { const b = Buffer.alloc(nd.n * RL); nd.seq.forEach((i, j) => rec.copy(b, j * RL, i * RL, i * RL + RL)); if (b.length) fs.writeSync(w, b); } fs.closeSync(w); fs.writeFileSync(opt.dump + '/nodes.json', JSON.stringify({ root: mn, max: mx, R, scale: H.scale, offset: H.offset, nodes: nodes.map(q => [0, q.d, q.x, q.y, q.z, q.n, q.mask]) })); }
