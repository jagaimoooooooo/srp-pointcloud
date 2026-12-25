// SRP v0.4 draft reader (same code as the converter uses)
self.SRP = (() => {
// SRP v0.4 draft - shared by the converter, the tools and the browser viewer (no dependencies)
const MAGIC = 0x1a505253, HEADER = 256, MODEL = 104 * 64 * 2, REGIONS = ['core', 'fine', 'style', 'cold'];
// how a node is cut into progressive segments: [start, step, reach] over its points in Morton order
const CUTS = { 3: [[0, 4, 0], [2, 4, 2], [1, 2, 1]], 5: [[0, 8, 0], [4, 8, 4], [2, 4, 2], [1, 4, 1], [3, 4, 1]] };
const segCount = (n, [start, step]) => n > start ? Math.ceil((n - start) / step) : 0;
function mortonIndex(n, cut) { const o = new Uint32Array(n); let w = 0; for (const [s, st] of cut) for (let i = s; i < n; i += st) o[w++] = i; return o; } // loaded order -> Morton order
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
    setModel(freq) { const [f, t] = plan(base, MODEL, 104 * 2048 * 4); this.u16(f, MODEL / 2).set(freq); X.tables(f, t); T = t; from0 = t + 104 * 2048 * 4; },
    // parts: compressed segments 0..k of one node. Returns points of segments from..k in loaded order: 10:10:10 positions and RGBA
    decode(parts, n, cut, from = 0) { const total = cut.slice(from, parts.length).reduce((s, c) => s + segCount(n, c), 0), big = Math.max(...parts.map(p => p.length)), [i, M, C, p, c] = plan(from0, big + 8, 4 * n, 4 * n, 4 * n, 4 * n), pos = new Uint32Array(total), rgba = new Uint8Array(4 * total); let w = 0;
      parts.forEach((b, s) => { const m = segCount(n, cut[s]); if (!m) return; this.u8(i, b.length).set(b); X.decode(n, ...cut[s], i, T, M, C, p, c); if (s >= from) { pos.set(this.u32(p, m), w); rgba.set(this.u8(c, 4 * m), 4 * w); w += m; } }); return { pos, rgba, m: total }; } };
}
// exact low bits (3*lb bits per point, Morton order) -> x, y, z per point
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
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('not an SRP file'); if (buf[4] !== 0 || buf[5] !== 4) throw new Error(`SRP ${buf[4]}.${buf[5]} is not supported by this 0.4 reader`);
  return { version: buf[4] + '.' + buf[5], cut: CUTS[buf[6]], points: u64(8), nodes: u64(16), scale: f3(24), offset: f3(48), root: i3(72), rootLog2: buf[84], gridLog2: buf[85], hiBits: buf[86], levels: buf[87], dirOff: u64(88), dirLen: dv.getUint32(96, true), dirRaw: dv.getUint32(100, true), firstRead: u64(104),
    regions: { core: u64(112), fine: u64(120), style: u64(128), cold: u64(136) }, meta: u64(144), fileLen: u64(152), min: i3(160), max: i3(172), dirCrc: dv.getUint32(184, true) };
}
function readDirectory(h, dir) { // directory: json length, json, probability model, then one root page per tree
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), jl = dv.getUint32(0, true); h.info = JSON.parse(new TextDecoder().decode(dir.subarray(4, 4 + jl))); let o = 4 + jl; h.model = new Uint16Array(Uint8Array.prototype.slice.call(dir, o, o + MODEL).buffer); o += MODEL; h.known = [];
  h.trees = h.info.trees.map((t, i) => { const len = dv.getUint32(o, true), nodes = readPage(h, i, null, dir.subarray(o + 4, o + 4 + len)); o += 4 + len; return nodes; }); return h;
}
// A page holds consecutive levels of one subtree. Keys and byte offsets of nodes are not stored: they follow from the order.
// Because every run is in Morton order, the nodes below any node are contiguous in every run, so one start offset per run is enough.
function readPage(h, tree, owner, page) {
  const dv = new DataView(page.buffer, page.byteOffset, page.byteLength), u64 = o => Number(dv.getBigUint64(o, true)), S = h.cut.length, REC = 4 * S + 16, levels = dv.getUint16(0, true), total = dv.getUint32(4, true), pagedN = dv.getUint32(8, true), RUN = 4 + 8 * (S + 3); let o = 12 + RUN * levels, po = o + total * REC; const out = [];
  const kidsOf = nd => { const r = []; for (let c = 0; c < 8; c++) if (nd.mask >> c & 1) r.push({ x: nd.x * 2 + (c & 1), y: nd.y * 2 + (c >> 1 & 1), z: nd.z * 2 + (c >> 2 & 1), parent: nd }); return r; };
  let prev = owner ? kidsOf(owner) : [{ x: 0, y: 0, z: 0, parent: null }], d = owner ? owner.d + 1 : 0;
  for (let l = 0; l < levels; l++, d++) { const r = 12 + RUN * l; if (dv.getUint32(r, true) !== prev.length) throw new Error('index page does not match its parent'); const at = Array.from({ length: S + 3 }, (_, q) => u64(r + 4 + 8 * q)), lb = lowBits(h, d), next = [];
    for (const key of prev) { const n = dv.getUint32(o, true), segLen = [], seg = at.slice(0, S); for (let q = 0; q < S; q++) { segLen.push(dv.getUint32(o + 4 + 4 * q, true)); at[q] += segLen[q]; } const e = o + 4 + 4 * S, fl = fineLen(n, lb);
      const nd = { id: h.known.length, tree, d, ...key, n, lb, seg, segLen, fine: at[S], fineLen: fl, style: at[S + 1], styleLen: dv.getUint32(e, true), cold: at[S + 2], coldLen: dv.getUint32(e + 4, true), mask: page[e + 8], spacing: 2 ** (page[e + 9] / 8), zlo: page[e + 10] / 255, zhi: page[e + 11] / 255, kids: [], page: null };
      at[S] += fl; at[S + 1] += nd.styleLen; at[S + 2] += nd.coldLen; h.known.push(nd); if (nd.parent) nd.parent.kids.push(nd); out.push(nd); o += REC;
      if (nd.mask) { if (l === levels - 1) { nd.page = { off: u64(po), len: dv.getUint32(po + 8, true), raw: dv.getUint32(po + 12, true) }; po += 16; } else next.push(...kidsOf(nd)); } }
    prev = next; }
  if (owner) owner.page = null; return out;
}

return { MAGIC, CUTS, segCount, mortonIndex, lowBits, fineLen, nodeOrigin, crc32, createCodec, decodeFine, packLow, grouping, encodeColumn, decodeColumn, decodeAttributes, readHeader, readDirectory, readPage, HEADER, MODEL, REGIONS };
})();
