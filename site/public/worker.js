// one decoder worker; every format uses the same pool size
importScripts('laz-perf.js', 'meshopt.js', 'format.js');
let laz = null, K = null; const kept = new Map(), hot = new Set(); let held = 0;
function cool(s) { if (s.st) { held -= 8 * s.n; s.st = null; s.upto = 0; } hot.delete(s); }
const FT = 0.01; // integer unit in feet
async function inflate(b) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
const jobs = {
  async init(m) { await MeshoptDecoder.ready; if (m.wasm) laz = await createLazPerf({ wasmBinary: m.wasm }); if (m.srp) { K = await SRP.createCodec(m.srp); K.setModel(m.model); } return {}; },
  // SRP: one segment of a node (1/4, 1/4 or 1/2 of its points); earlier segments stay here as the predictor
  // what stays between segments is the compressed quarter(s); decoded neighbours live only in a small cache
  async srp(m) {
    let s = kept.get(m.key); if (!s) kept.set(m.key, s = { n: m.n, z: [], st: null, upto: 0 }); if (m.seg < 2 && !s.z[m.seg]) { s.z[m.seg] = m.buf; held += m.buf.length; }
    if (!s.st) { s.st = {}; s.upto = 0; held += 8 * m.n; } for (let q = s.upto; q < m.seg; q++) if (s.z[q]) K.decode(s.z[q], m.n, q, s.st);
    const { pos, rgba } = K.decode(m.buf, m.n, m.seg, s.st); s.upto = Math.max(s.upto, m.seg + 1); hot.delete(s); hot.add(s); if (s.upto === 3) cool(s); for (const h of hot) { if (hot.size <= 8) break; cool(h); } return { pos, rgba, held };
  },
  async drop(m) { const s = kept.get(m.key); if (s) { cool(s); for (const b of s.z) if (b) held -= b.length; kept.delete(m.key); } return { held }; },
  async fine(m) { const l = SRP.decodeFine(m.buf, m.n, m.lb), o = SRP.mortonIndex(m.n), low = new Uint32Array(m.n); for (let i = 0; i < m.n; i++) low[i] = l[o[i]]; return { low }; },
  // COPC: LAZ chunk (PDRF 7) through laz-perf, positions as float32 relative to the node
  async copc(m) {
    const n = m.n, p = laz._malloc(m.buf.length), d = laz._malloc(36), pos = new Float32Array(3 * n), rgba = new Uint8Array(4 * n), dec = new laz.ChunkDecoder();
    laz.HEAPU8.set(m.buf, p); dec.open(7, 36, p); let H = laz.HEAPU8, I = laz.HEAP32;
    for (let i = 0; i < n; i++) { dec.getPoint(d); if (H !== laz.HEAPU8) { H = laz.HEAPU8; I = laz.HEAP32; } const o = i, q = d >> 2;
      pos[3 * o] = (I[q] - m.org[0]) * FT; pos[3 * o + 1] = (I[q + 1] - m.org[1]) * FT; pos[3 * o + 2] = (I[q + 2] - m.org[2]) * FT; rgba[4 * o] = H[d + 31]; rgba[4 * o + 1] = H[d + 33]; rgba[4 * o + 2] = H[d + 35]; rgba[4 * o + 3] = 255; }
    dec.delete(); laz._free(p); laz._free(d); return { pos, rgba };
  },
  // 3D Tiles 1.1: glb, float32 or EXT_meshopt_compression
  async tiles(m) {
    const b = m.buf, dv = new DataView(b.buffer, b.byteOffset, b.length), jl = dv.getUint32(12, true), g = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))), bin = 28 + jl, n = g.accessors[0].count, v = g.bufferViews, nd = g.nodes[0];
    const view = i => { const e = v[i].extensions?.EXT_meshopt_compression, o = e ?? v[i], s = b.subarray(bin + o.byteOffset, bin + o.byteOffset + o.byteLength); if (!e) return s.slice(); const out = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, s, e.mode, e.filter); return out; };
    const P = view(0), C = view(1); return { pos: g.accessors[0].componentType === 5126 ? new Float32Array(P.buffer) : new Uint16Array(P.buffer), rgba: C, scale: nd.scale ? nd.scale[0] : 1 };
  },
  // click: nearest point to the ray, then the cold attributes of that one node
  async pick(m) {
    const n = m.n, st = {}, pos = new Uint32Array(n), low = SRP.decodeFine(m.fine, n, m.lb), idx = SRP.mortonIndex(n); let z = 0; m.segs.forEach((b, s) => { if (b.length) for (const v of K.decode(b, n, s, st).pos) pos[idx[z++]] = v; }); const [ox, oy, oz] = m.o, [dx, dy, dz] = m.dir; let best = Infinity, bi = -1, bt = 0; const k = 2 ** m.lb;
    for (let i = 0; i < n; i++) { const x = ((pos[i] & 1023) * k + (low[i] & 1023)) - ox, y = ((pos[i] >>> 10 & 1023) * k + (low[i] >>> 10 & 1023)) - oy, z = ((pos[i] >>> 20) * k + (low[i] >>> 20)) - oz, t = x * dx + y * dy + z * dz; if (t <= 0) continue; const a = (x * x + y * y + z * z - t * t) / (t * t); if (a < best) { best = a; bi = i; bt = t; } }
    if (bi < 0) return { angle: Infinity }; return { angle: best, t: bt, i: bi, q: [0, 10, 20].map(s => (pos[bi] >>> s & 1023) * k + (low[bi] >>> s & 1023)) };
  },
  async cold(m) {
    const n = m.n, at = m.i, s = await inflate(m.style), c = await inflate(m.cold), a = [0, 0, 0, 0], b = new Uint8Array(17);
    for (let i = 0; i <= at; i++) { for (let k = 0; k < 4; k++) a[k] = a[k] + s[k * n + i] & 255; for (let k = 0; k < 17; k++) b[k] ^= c[k * n + i]; }
    const d = new DataView(b.buffer); return { intensity: a[0] | a[1] << 8, cls: a[2], strip: a[3] | b[3] << 8, ret: b[0] & 15, rets: b[0] >> 4, angle: d.getInt16(4, true) * 0.006, gps: d.getFloat64(6, true) };
  },
};
// strictly one job at a time, so that the reported time is the time of that job alone
let chain = Promise.resolve();
async function run(m) { const t = performance.now(); try { const r = await jobs[m.job](m); r.id = m.id; r.ms = performance.now() - t; postMessage(r, [r.pos, r.rgba, r.low].filter(Boolean).map(a => a.buffer)); } catch (x) { postMessage({ id: m.id, error: String(x && x.message || x) }); } }
self.onmessage = e => { chain = chain.then(() => run(e.data)); };
