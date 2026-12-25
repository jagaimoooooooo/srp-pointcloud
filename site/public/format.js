// SRP v0.3 draft reader (same code as the prototype converter uses)
self.SRP=(()=>{
// SRP v0.3 draft - shared by the converter, the verifier and the browser viewer (no dependencies)
const MAGIC = 0x1a505253, HEADER = 256, LAYER_REC = 64, LEVEL_REC = 64, NODE_REC = 28, COLD_W = 17, MODEL = 104 * 64 * 2, PART = [0.25, 0.5, 1];
const lowBits = (h, d) => Math.max(0, h.rootLog2 - d - h.hiBits);            // bits per axis kept in the FINE region
const fineLen = (n, lb) => Math.ceil(3 * lb * n / 8);
// Each node holds its points in Morton order, split in three segments: every 4th point, the ones half-way, the rest.
// Any number of leading segments is an even subset of the node, so a viewer can stop after 1/4 or 1/2 of it.
const START = [0, 2, 1], STEP = [4, 4, 2];
const segCount = (n, s) => n > START[s] ? Math.ceil((n - START[s]) / STEP[s]) : 0;
function mortonIndex(n) { const o = new Uint32Array(n); let w = 0; for (let s = 0; s < 3; s++) for (let i = START[s]; i < n; i += STEP[s]) o[w++] = i; return o; } // loaded order -> Morton order

// thin wrapper round codec.wasm
async function createCodec(wasm) {
  const { instance: { exports: X } } = await WebAssembly.instantiate(wasm, {}), base = X.__heap_base.value + 15 & ~15; let T = 0, top0 = base;
  const need = b => { const have = X.memory.buffer.byteLength; if (b > have) X.memory.grow(Math.ceil((b - have) / 65536)); };
  const plan = (from, ...sizes) => { const r = []; for (const s of sizes) { r.push(from); from = from + s + 15 & ~15; } need(from + 64); return r; };
  return { X, plan, get start() { return top0; }, u8: (p, n) => new Uint8Array(X.memory.buffer, p, n), u16: (p, n) => new Uint16Array(X.memory.buffer, p, n), u32: (p, n) => new Uint32Array(X.memory.buffer, p, n),
    setModel(freq) { const [f, t] = plan(base, MODEL, 104 * 2048 * 4); this.u16(f, MODEL / 2).set(freq); X.tables(f, t); T = t; top0 = t + 104 * 2048 * 4; },
    // state: { M, C } from the previous segments of the same node (created on segment 0)
    decode(bytes, n, seg, state) { const m = segCount(n, seg), [i, M, C, p, c] = plan(top0, bytes.length + 8, 4 * n, 4 * n, 4 * m, 4 * m); this.u8(i, bytes.length).set(bytes); if (state.M) { this.u32(M, n).set(state.M); this.u32(C, n).set(state.C); }
      X.decode(n, seg, i, T, M, C, p, c); state.M = this.u32(M, n).slice(); state.C = this.u32(C, n).slice(); return { pos: this.u32(p, m).slice(), rgba: new Uint8Array(this.u8(c, 4 * m)), m }; } };
}
// fine plane (3*lb bits/point, Morton order) -> x | y<<10 | z<<20 for every point (lb <= 10 in this draft)
function decodeFine(b, n, lb) {
  const out = new Uint32Array(n), k = (1 << lb) - 1; let acc = 0, have = 0, p = 0;
  const take = () => { while (have < lb) { acc |= b[p++] << have; have += 8; } const v = acc & k; acc >>>= lb; have -= lb; return v; };
  if (lb) for (let i = 0; i < n; i++) { const x = take(), y = take(), z = take(); out[i] = x | y << 10 | z << 20; }
  return out;
}
const nodeOrigin = (h, nd, a) => h.root[a] + [nd.x, nd.y, nd.z][a] * 2 ** (h.rootLog2 - nd.d);

function readHeader(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), u64 = o => Number(dv.getBigUint64(o, true)), f3 = o => [0, 8, 16].map(i => dv.getFloat64(o + i, true)), i3 = o => [0, 4, 8].map(i => dv.getInt32(o + i, true));
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('not an SRP file');
  return { version: buf[4] + '.' + buf[5], codec: buf[6], points: u64(8), nodes: dv.getUint32(16, true), layers: dv.getUint16(20, true), levels: dv.getUint16(22, true), scale: f3(24), offset: f3(48), root: i3(72), rootLog2: buf[84], gridLog2: buf[85], hiBits: buf[86],
    dirOff: u64(88), dirLen: dv.getUint32(96, true), dirRaw: dv.getUint32(100, true), firstRead: u64(104), core: u64(112), fine: u64(120), style: u64(128), cold: u64(136), meta: u64(144), fileLen: u64(152), min: i3(160), max: i3(172) };
}
// node keys and byte offsets are not stored: both follow from the order (level by level, Morton inside a level)
function readDirectory(h, dir) {
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), u64 = o => Number(dv.getBigUint64(o, true)), base = h.layers * LAYER_REC, recs = base + h.layers * h.levels * LEVEL_REC; h.trees = []; h.model = new Uint16Array(Uint8Array.prototype.slice.call(dir, recs + h.nodes * NODE_REC, recs + h.nodes * NODE_REC + MODEL).buffer);
  for (let l = 0; l < h.layers; l++) { const tree = []; let prev = [{ x: 0, y: 0, z: 0, parent: null }];
    for (let d = 0; d < h.levels; d++) { const r = base + (l * h.levels + d) * LEVEL_REC, lb = lowBits(h, d); if (dv.getUint32(r, true) !== prev.length) throw new Error('index mismatch');
      const first = dv.getUint32(r + 4, true); const seg = [u64(r + 16), u64(r + 24), u64(r + 32)]; let fine = u64(r + 40), style = u64(r + 48), cold = u64(r + 56); const next = [];
      prev.forEach((key, i) => { const o = recs + (first + i) * NODE_REC, n = dv.getUint32(o, true);
        const nd = { id: tree.length, layer: l, d, ...key, n, lb, seg: [...seg], segLen: [4, 8, 12].map(q => dv.getUint32(o + q, true)), fine, fineLen: fineLen(n, lb), style, styleLen: dv.getUint32(o + 16, true), cold, coldLen: dv.getUint32(o + 20, true), mask: dir[o + 24], kids: [] };
        for (let q = 0; q < 3; q++) seg[q] += nd.segLen[q]; fine += nd.fineLen; style += nd.styleLen; cold += nd.coldLen; if (nd.parent) nd.parent.kids.push(nd); tree.push(nd);
        for (let c = 0; c < 8; c++) if (nd.mask >> c & 1) next.push({ x: key.x * 2 + (c & 1), y: key.y * 2 + (c >> 1 & 1), z: key.z * 2 + (c >> 2 & 1), parent: nd }); });
      prev = next; }
    h.trees.push(tree); }
  return h;
}

return {MAGIC,lowBits,fineLen,segCount,mortonIndex,createCodec,decodeFine,nodeOrigin,readHeader,readDirectory,HEADER,LAYER_REC,LEVEL_REC,NODE_REC,COLD_W,MODEL,PART};})();
