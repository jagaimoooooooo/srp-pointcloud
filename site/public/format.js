// SRP v0.5 draft reader (same code as the converter uses)
self.SRP = (() => {
// SRP v0.5 draft - shared by the converter, the tools and the browser viewer (no dependencies)
const MAGIC = 0x1a505253, HEADER = 256, NCTX = 200, MODEL = NCTX * 64 * 2, REGIONS = ['core', 'fine', 'style', 'cold'];
// Points are chosen in steps. Step k holds the points that keep a distance of spacing(h, k) to all points chosen before,
// so every step covers the whole scene evenly and has about twice the points of the step before. A segment is one step of one node
// (or a few steps, when they are small); k is its first step.
const spacing = (h, k) => h.step0 * 2 ** (-k / h.perLevel);
// Segments and exact low bits are stored segment after segment. The attributes of a node are stored in Morton order over the whole node,
// because they compress better that way. order[i] = position in the first order of the point that is number i in the second
function mortonOrder(key) { let n = key.length, p = Uint32Array.from({ length: n }, (_, j) => j), q = new Uint32Array(n); const c = new Uint32Array(1025); for (const sh of [0, 10, 20]) { c.fill(0); for (let j = 0; j < n; j++) c[(key[j] >>> sh & 1023) + 1]++; for (let j = 0; j < 1024; j++) c[j + 1] += c[j]; for (let j = 0; j < n; j++) { const t = p[j]; q[c[key[t] >>> sh & 1023]++] = t; } [p, q] = [q, p]; } return p; }
const SPREAD = new Uint32Array(1024); for (let i = 0; i < 1024; i++) for (let b = 0; b < 10; b++) if (i >> b & 1) SPREAD[i] |= 1 << 3 * b;
const mortonKeys = pos => pos.map(p => SPREAD[p & 1023] | SPREAD[p >>> 10 & 1023] << 1 | SPREAD[p >>> 20 & 1023] << 2);
const lowBits = (h, d) => Math.max(0, h.rootLog2 - d - h.hiBits);
const fineLen = (n, lb) => Math.ceil(3 * lb * n / 8);
const nodeOrigin = (h, nd, a) => h.root[a] + [nd.x, nd.y, nd.z][a] * 2 ** (h.rootLog2 - nd.d);
const CRC = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; CRC[i] = c; }
function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; }

// ---------- core codec: thin wrapper round codec.wasm
async function createCodec(wasm) {
  const { instance: { exports: X } } = await WebAssembly.instantiate(wasm, {}), base = X.__heap_base.value + 15 & ~15; let T = 0, from0 = base;
  const need = b => { const have = X.memory.buffer.byteLength; if (b > have) X.memory.grow(Math.ceil((b - have) / 65536)); };
  const plan = (from, ...sizes) => { const r = []; for (const s of sizes) { r.push(from); from = from + s + 15 & ~15; } need(from + 64); return r; };
  return { X, plan, get start() { return from0; }, u8: (p, n) => new Uint8Array(X.memory.buffer, p, n), u16: (p, n) => new Uint16Array(X.memory.buffer, p, n), u32: (p, n) => new Uint32Array(X.memory.buffer, p, n),
    setModel(freq) { const [f, t] = plan(base, MODEL, NCTX * 2048 * 4); this.u16(f, MODEL / 2).set(freq); X.tables(f, t); T = t; from0 = t + NCTX * 2048 * 4; },
    // parts: compressed segments 0..k of one node, count: points per segment. Returns the points of segments from..k: 10:10:10 positions and RGBA
    decode(parts, count, from = 0) { const S = parts.length, sum = (a, b) => { let t = 0; for (let i = a; i < b; i++) t += count[i]; return t; }, all = sum(0, S), total = sum(from, S), big = Math.max(...parts.map(p => p.length)), most = Math.max(...count.slice(0, S)); let [i, M, C, M2, C2, g, p, c] = plan(from0, big + 8, 4 * all, 4 * all, 4 * all, 4 * all, 4 * all + 32, 4 * most, 4 * most); const pos = new Uint32Array(total), rgba = new Uint8Array(4 * total); let w = 0, q = 0;
      parts.forEach((b, s) => { const m = count[s]; this.u8(i, b.length).set(b); if (s) { X.decodeNext(q, m, i, T, M, C, M2, C2, g, p, c); [M, C, M2, C2] = [M2, C2, M, C]; } else X.decodeFirst(m, i, T, M, C, p, c); q += m; if (s >= from) { pos.set(this.u32(p, m), w); rgba.set(this.u8(c, 4 * m), 4 * w); w += m; } }); return { pos, rgba, m: total }; } };
}
// exact low bits (3*lb bits per point, stored order) -> x, y, z per point
function decodeFine(b, n, lb) { const o = new Uint32Array(3 * n), k = 2 ** lb - 1; let acc = 0, have = 0, p = 0; if (lb) for (let i = 0; i < 3 * n; i++) { while (have < lb) { acc = (acc | b[p++] << have) >>> 0; have += 8; } o[i] = acc & k; acc = lb === 32 ? 0 : acc >>> lb; have -= lb; } return o; }
const packLow = (x, y, z, lb) => lb <= 10 ? x | y << 10 | z << 20 : x >>> lb - 10 | y >>> lb - 10 << 10 | z >>> lb - 10 << 20; // what the GPU gets: 20 bits per axis in all

// ---------- attributes: columns of w-byte values, split in byte planes, one deflate stream per region and node
// method bit 0: difference to the previous value (zigzag); bit 1: points regrouped by source id first
function grouping(src) { const n = src.length, m = new Map(); for (const v of src) m.set(v, (m.get(v) || 0) + 1); const at = new Map(); let s = 0; for (const k of [...m.keys()].sort((a, b) => a - b)) { at.set(k, s); s += m.get(k); } const o = new Uint32Array(n); for (let i = 0; i < n; i++) { const k = src[i], p = at.get(k); o[p] = i; at.set(k, p + 1); } return o; }
const wrap = { 1: v => v << 24 >> 24, 2: v => v << 16 >> 16, 4: v => v | 0 };
const read = (b, o, w) => w === 1 ? b[o] : w === 2 ? b[o] | b[o + 1] << 8 : (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
function encodeColumn(col, n, w, method, group) { // col: n*w bytes, little endian
  const out = new Uint8Array(n * w), at = method & 2 ? i => group[i] : i => i;
  if (!(method & 1)) { for (let i = 0; i < n; i++) { const o = at(i) * w; for (let k = 0; k < w; k++) out[k * n + i] = col[o + k]; } return out; }
  if (w === 8) { const v = new BigInt64Array(col.buffer.slice(col.byteOffset, col.byteOffset + 8 * n)); let p = 0n; for (let i = 0; i < n; i++) { const x = v[at(i)], d = BigInt.asIntN(64, x - p); p = x; const z = BigInt.asUintN(64, d << 1n ^ d >> 63n); let lo = Number(z & 0xffffffffn), hi = Number(z >> 32n); for (let k = 0; k < 4; k++) { out[k * n + i] = lo >>> 8 * k; out[(k + 4) * n + i] = hi >>> 8 * k; } } return out; }
  let p = 0; const f = wrap[w]; for (let i = 0; i < n; i++) { const x = read(col, at(i) * w, w), d = f(x - p), z = d << 1 ^ d >> 31; p = x; for (let k = 0; k < w; k++) out[k * n + i] = z >>> 8 * k; } return out;
}
function decodeColumn(b, n, w, method, group) {
  const col = new Uint8Array(n * w), at = method & 2 ? i => group[i] : i => i;
  if (!(method & 1)) { for (let i = 0; i < n; i++) { const o = at(i) * w; for (let k = 0; k < w; k++) col[o + k] = b[k * n + i]; } return col; }
  if (w === 8) { const v = new BigInt64Array(col.buffer); let p = 0n; for (let i = 0; i < n; i++) { let lo = 0, hi = 0; for (let k = 0; k < 4; k++) { lo |= b[k * n + i] << 8 * k; hi |= b[(k + 4) * n + i] << 8 * k; } const z = BigInt(hi >>> 0) << 32n | BigInt(lo >>> 0), d = z >> 1n ^ -(z & 1n); p = BigInt.asIntN(64, p + d); v[at(i)] = p; } return col; }
  let p = 0; for (let i = 0; i < n; i++) { let z = 0; for (let k = 0; k < w; k++) z |= b[k * n + i] << 8 * k; p = p + (z >>> 1 ^ -(z & 1)) | 0; const o = at(i) * w; for (let k = 0; k < w; k++) col[o + k] = p >>> 8 * k; } return col;
}
// A region of one node = 4 bytes per column (kind | method << 4, then a 24-bit length), then the columns.
// kind 0: every value is the same (stored once), 1: deflate, 2: stored. Columns are inflated one by one, so a viewer can ask for just one.
// inflate: bytes -> bytes (may be async). Everything that is regrouped by source needs the style region too.
async function decodeAttributes(h, n, style, cold, inflate, only = null) {
  const out = {}; let group = null;
  for (const [r, b] of [['style', style], ['cold', cold]]) { if (!b) continue; const list = h.info.fields.filter(f => f.region === r); let o = 4 * list.length;
    for (const [q, f] of list.entries()) { const kind = b[4 * q] & 15, method = b[4 * q] >> 4, len = b[4 * q + 1] | b[4 * q + 2] << 8 | b[4 * q + 3] << 16, part = b.subarray(o, o + len); o += len; if (only && !only.includes(f.name) && f.name !== 'source') continue;
      if (kind === 0) { const c = new Uint8Array(n * f.width); for (let i = 0; i < n; i++) c.set(part, i * f.width); out[f.name] = c; } else out[f.name] = decodeColumn(kind === 1 ? await inflate(part) : part, n, f.width, method, group);
      if (f.name === 'source') { const s = new Array(n); for (let i = 0; i < n; i++) s[i] = read(out.source, i * f.width, f.width); group = grouping(s); } } }
  return out;
}

// ---------- header, directory, index pages
function readHeader(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), u64 = o => Number(dv.getBigUint64(o, true)), f3 = o => [0, 8, 16].map(i => dv.getFloat64(o + i, true)), i3 = o => [0, 4, 8].map(i => dv.getInt32(o + i, true));
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('not an SRP file'); if (buf[4] !== 0 || buf[5] !== 5) throw new Error(`SRP ${buf[4]}.${buf[5]} is not supported by this 0.5 reader`);
  return { version: buf[4] + '.' + buf[5], perLevel: buf[6], step0: dv.getFloat64(192, true), points: u64(8), nodes: u64(16), scale: f3(24), offset: f3(48), root: i3(72), rootLog2: buf[84], gridLog2: buf[85], hiBits: buf[86], levels: buf[87], dirOff: u64(88), dirLen: dv.getUint32(96, true), dirRaw: dv.getUint32(100, true), firstRead: u64(104),
    regions: { core: u64(112), fine: u64(120), style: u64(128), cold: u64(136) }, meta: u64(144), fileLen: u64(152), min: i3(160), max: i3(172), dirCrc: dv.getUint32(184, true) };
}
function readDirectory(h, dir) { // directory: json length, json, probability model, then one root page per tree
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), jl = dv.getUint32(0, true); h.info = JSON.parse(new TextDecoder().decode(dir.subarray(4, 4 + jl))); let o = 4 + jl; h.model = new Uint16Array(Uint8Array.prototype.slice.call(dir, o, o + MODEL).buffer); o += MODEL; h.known = [];
  h.trees = h.info.trees.map((t, i) => { const len = dv.getUint32(o, true), nodes = readPage(h, i, null, dir.subarray(o + 4, o + 4 + len)); o += 4 + len; return nodes; }); return h;
}
// A page holds consecutive levels of one subtree. Keys and byte offsets of nodes are not stored: they follow from the order.
// Every run (the same step and level) is in Morton order, so the nodes below any node are contiguous in it and one start offset per run is enough.
// page: u16 levels, u16 0, u32 nodes, u32 child pages; per level: u32 nodes, u32 runs, u64 fine, style, cold, runs * (u32 step, u64 start);
// nodes: u8 mask, segments, zlo, zhi, spacing, 3 * 0, u32 style, cold, segments * (u8 step, u24 points, u32 bytes); child pages: u64 offset, u32 bytes, raw bytes
function readPage(h, tree, owner, page) {
  const dv = new DataView(page.buffer, page.byteOffset, page.byteLength), u32 = o => dv.getUint32(o, true), u64 = o => Number(dv.getBigUint64(o, true)), levels = dv.getUint16(0, true), out = [], heads = []; let o = 12, last = [];
  for (let l = 0; l < levels; l++) { const H = { count: u32(o), fine: u64(o + 8), style: u64(o + 16), cold: u64(o + 24), run: new Map() }, runs = u32(o + 4); o += 32; for (let q = 0; q < runs; q++, o += 12) H.run.set(u32(o), u64(o + 4)); heads.push(H); }
  const kidsOf = nd => { const r = []; for (let c = 0; c < 8; c++) if (nd.mask >> c & 1) r.push({ x: nd.x * 2 + (c & 1), y: nd.y * 2 + (c >> 1 & 1), z: nd.z * 2 + (c >> 2 & 1), parent: nd }); return r; };
  let prev = owner ? kidsOf(owner) : [{ x: 0, y: 0, z: 0, parent: null }], d = owner ? owner.d + 1 : 0;
  for (const H of heads) { if (H.count !== prev.length) throw new Error('index page does not match its parent'); const lb = lowBits(h, d), next = [];
    for (const key of prev) { const S = page[o + 1], seg = [], segLen = [], step = [], count = []; let n = 0; for (let q = 0; q < S; q++) { const e = o + 16 + 8 * q, k = page[e], c = u32(e) >>> 8, len = u32(e + 4), at = H.run.get(k); step.push(k); count.push(c); seg.push(at); segLen.push(len); H.run.set(k, at + len); n += c; }
      const fl = fineLen(n, lb), nd = { id: h.known.length, tree, d, ...key, n, lb, step, count, seg, segLen, fine: H.fine, fineLen: fl, style: H.style, styleLen: u32(o + 8), cold: H.cold, coldLen: u32(o + 12), mask: page[o], spacing: 2 ** (page[o + 4] / 8), zlo: page[o + 2] / 255, zhi: page[o + 3] / 255, kids: [], page: null };
      H.fine += fl; H.style += nd.styleLen; H.cold += nd.coldLen; h.known.push(nd); if (nd.parent) nd.parent.kids.push(nd); out.push(nd); o += 16 + 8 * S; if (nd.mask) { if (H === heads.at(-1)) last.push(nd); else next.push(...kidsOf(nd)); } }
    prev = next; d++; }
  for (const nd of last) { nd.page = { off: u64(o), len: u32(o + 8), raw: u32(o + 12) }; o += 16; }
  if (owner) owner.page = null; return out;
}
return { HEADER, MAGIC, MODEL, NCTX, REGIONS, crc32, createCodec, decodeAttributes, decodeColumn, decodeFine, encodeColumn, fineLen, grouping, lowBits, mortonKeys, mortonOrder, nodeOrigin, packLow, readDirectory, readHeader, readPage, spacing };
})();
