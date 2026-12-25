// one decoder worker; every format gets the same number of them
importScripts('laz-perf.js', 'meshopt.js', 'format.js');
let laz = null, K = null, attr = false; const FT = 0.01; // COPC positions in hundredths of the integer step, as in the 3D Tiles of the demo; app.js turns them into metres
const inflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
const kept = new Map(); let held = 0, gen = -1;
const jobs = {
  async init(m) { await MeshoptDecoder.ready; if (m.wasm) laz = await createLazPerf({ wasmBinary: m.wasm }); if (m.srp) { K = await SRP.createCodec(m.srp); K.setModel(m.model, null, m.digits); } return {}; },
  inflate: async m => ({ data: await inflate(m.buf) }),
  // SRP: segments 0..k of a node; returns the points of the new ones only. What the next segments of the node will need is kept for a while,
  // so nothing has to be decoded twice; if it is gone by then, the node starts again from its first segment
  async srp(m) {
    if (m.gen !== gen) { gen = m.gen; kept.clear(); held = 0; }
    let st = kept.get(m.key); if (st) { kept.delete(m.key); held -= 16 * st.q; if (st.k !== m.from) st = null; }
    const r = st ? K.decode(m.parts.slice(m.from), m.count.slice(m.from), m.nd, 0, st, m.more) : K.decode(m.parts, m.count, m.nd, m.from, null, m.more);
    if (r.state) { r.state.k = m.parts.length; kept.set(m.key, r.state); held += 16 * r.state.q; for (const [k, s] of kept) { if (held <= m.keep) break; kept.delete(k); held -= 16 * s.q; } }
    return { pos: r.pos, rgba: r.rgba, kept: held, again: st ? 0 : m.count.slice(0, m.from).reduce((x, y) => x + y, 0) };
  },
  // exact low bits, in the order the points went to the GPU
  async fine(m) { const n = m.n, cap = Math.max(m.cap || n, n), l = SRP.decodeFine(m.buf, n, m.lb), low = new Uint32Array(cap); for (let i = 0; i < n; i++) { const q = 3 * i; low[i] = SRP.packLow(l[q], l[q + 1], l[q + 2], m.lb); } if (cap > n) { const h = Math.floor((2 ** m.lb - 1) / 2); low.fill(SRP.packLow(h, h, h, m.lb), n); } return { low, cap, k: n }; },
  // COPC: LAZ chunk (point format 7) through laz-perf, positions as float32 relative to the node
  async copc(m) {
    const b = m.parts[0], n = m.n, p = laz._malloc(b.length), d = laz._malloc(36), pos = new Float32Array(3 * n), rgba = new Uint8Array(4 * n), dec = new laz.ChunkDecoder(); laz.HEAPU8.set(b, p); dec.open(7, 36, p); let H = laz.HEAPU8, I = laz.HEAP32;
    for (let i = 0; i < n; i++) { dec.getPoint(d); if (H !== laz.HEAPU8) { H = laz.HEAPU8; I = laz.HEAP32; } const q = d >> 2; pos[3 * i] = (I[q] - m.org[0]) * FT; pos[3 * i + 1] = (I[q + 1] - m.org[1]) * FT; pos[3 * i + 2] = (I[q + 2] - m.org[2]) * FT; rgba[4 * i] = H[d + 31]; rgba[4 * i + 1] = H[d + 33]; rgba[4 * i + 2] = H[d + 35]; rgba[4 * i + 3] = 255; }
    dec.delete(); laz._free(p); laz._free(d); return { pos, rgba };
  },
  // 3D Tiles 1.1: glb with float32 positions, or EXT_meshopt_compression
  async tiles(m) {
    const b = m.parts[0], dv = new DataView(b.buffer, b.byteOffset, b.length), jl = dv.getUint32(12, true), g = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))), bin = 28 + jl, v = g.bufferViews, nd = g.nodes[0];
    const view = i => { const e = v[i].extensions?.EXT_meshopt_compression, o = e ?? v[i], s = b.subarray(bin + o.byteOffset, bin + o.byteOffset + o.byteLength); if (!e) return s.slice(); const out = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, s, e.mode, e.filter); return out; };
    const P = view(0), rgba = view(1); return { pos: g.accessors[0].componentType === 5126 ? new Float32Array(P.buffer) : new Uint16Array(P.buffer), rgba, scale: nd.scale ? nd.scale[0] : 1 };
  },
  // click: the point of this node closest to the ray, with exact coordinates
  async pick(m) {
    const n = m.n, { pos, rgba } = K.decode(m.parts, m.count, m.nd), low = SRP.decodeFine(m.fine, n, m.lb), k = 2 ** m.lb, [ox, oy, oz] = m.o, [dx, dy, dz] = m.dir; let best = Infinity, bi = -1, bt = 0, bq = null;
    for (let j = 0; j < n; j++) { const q = [0, 1, 2].map(a => (pos[j] >>> 10 * a & 1023) * k + low[3 * j + a]), x = q[0] - ox, y = q[1] - oy, z = q[2] - oz, t = x * dx + y * dy + z * dz; if (t <= 0) continue; const a = (x * x + y * y + z * z - t * t) / (t * t); if (a < best) { best = a; bi = j; bt = t; bq = q; } }
    return { angle: best, t: bt, i: bi, q: bq, pos, rgba };
  },
  // everything else about one point: the style and cold regions of its node
  async cold(m) {
    if (!attr) { K.setAttributeModel(new Uint16Array((await inflate(m.model)).buffer)); attr = true; }
    const A = await SRP.decodeAttributes({ info: m.info }, K, { n: m.n, count: m.count, ...m.nd }, m.pos, m.rgba, m.style, m.cold, inflate), v = (k, f, w) => new DataView(A[k].buffer, A[k].byteOffset + m.i * w, w)[f](0, true), r = A.returns[m.i], old = m.info.pointFormat < 6; // point formats 0-5: 3-bit returns, whole-degree angle
    return { intensity: A.intensity ? v('intensity', 'getUint16', 2) : null, cls: old ? A.class[m.i] & 31 : A.class[m.i], strip: v('source', 'getUint16', 2), ret: old ? r & 7 : r & 15, rets: old ? r >> 3 & 7 : r >> 4, angle: old ? v('angle', 'getInt8', 1) : v('angle', 'getInt16', 2) * 0.006, gps: A.gps ? v('gps', 'getFloat64', 8) : null };
  },
};
// strictly one job at a time, so that the reported time is the time of that job alone
let chain = Promise.resolve();
async function run(m) { const t = performance.now(); try { const r = await jobs[m.job](m); r.id = m.id; r.ms = performance.now() - t; postMessage(r, [r.pos, r.rgba, r.low].filter(Boolean).map(a => a.buffer)); } catch (x) { postMessage({ id: m.id, error: String(x && x.message || x) }); } }
self.onmessage = e => { chain = chain.then(() => run(e.data)); };
