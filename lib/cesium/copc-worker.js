// decoder worker of copc-cesium.mjs: the LAZ chunk of a node -> a glb with nothing but points. A classic worker: laz-perf is a script that defines createLazPerf
let laz = null; const LIN = new Uint16Array(256).map((_, i) => { const c = i / 255; return Math.round(65535 * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)); }); // LAS colours are sRGB, glTF wants linear

const jobs = {
  async init(m) { (0, eval)(new TextDecoder().decode(m.js)); laz = await createLazPerf({ wasmBinary: m.wasm }); return {}; },
  // positions: file coordinates -> metres from the middle of the node, turned into the local frame (east, north, up) by J. glTF: y is up
  tile(m) {
    const t0 = performance.now(), { b, n, pf, rl, scale: S, offset: O, c, J, mid } = m, p = laz._malloc(b.length), d = laz._malloc(rl), dec = new laz.ChunkDecoder(), pos = new Float32Array(3 * n), col = new Uint16Array(4 * n), RGB = pf === 6 ? -1 : 30, lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30];
    laz.HEAPU8.set(b, p); dec.open(pf, rl, p);
    for (let i = 0; i < n; i++) { dec.getPoint(d); const I = laz.HEAP32, U = laz.HEAPU16, q = d >> 2, r = [0, 1, 2].map(a => I[q + a] * S[a] + O[a] - c[a]);
      const e = [0, 1, 2].map(k => J[0][k] * r[0] + J[1][k] * r[1] + J[2][k] * r[2]), g = [e[0], e[2], -e[1]]; for (let k = 0; k < 3; k++) { pos[3 * i + k] = g[k]; if (g[k] < lo[k]) lo[k] = g[k]; if (g[k] > hi[k]) hi[k] = g[k]; }
      if (RGB > 0) { const u = (d + RGB) >> 1; for (let k = 0; k < 3; k++) col[4 * i + k] = LIN[U[u + k] >> 8]; } else col.fill(65535, 4 * i, 4 * i + 3); col[4 * i + 3] = 65535; }
    dec.delete(); laz._free(p); laz._free(d);
    const B = 12 * n, bin = new Uint8Array(B + 8 * n); bin.set(new Uint8Array(pos.buffer)); bin.set(new Uint8Array(col.buffer), B);
    const j = { asset: { version: '2.0' }, extensionsUsed: ['KHR_materials_unlit'], scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, translation: [mid[0], mid[2], -mid[1]] }], materials: [{ extensions: { KHR_materials_unlit: {} } }], meshes: [{ primitives: [{ mode: 0, material: 0, attributes: { POSITION: 0, COLOR_0: 1 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min: lo, max: hi }, { bufferView: 1, componentType: 5123, normalized: true, count: n, type: 'VEC4' }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: B, byteStride: 12, target: 34962 }, { buffer: 0, byteOffset: B, byteLength: 8 * n, byteStride: 8, target: 34962 }], buffers: [{ byteLength: bin.length }] };
    let t = JSON.stringify(j); t += ' '.repeat((4 - t.length % 4) % 4); const a = new TextEncoder().encode(t), g = new Uint8Array(28 + a.length + bin.length), v = new DataView(g.buffer); [0x46546c67, 2, g.length, a.length, 0x4e4f534a].forEach((x, i) => v.setUint32(4 * i, x, true)); g.set(a, 20); v.setUint32(20 + a.length, bin.length, true); v.setUint32(24 + a.length, 0x4e4942, true); g.set(bin, 28 + a.length); return { glb: g.buffer, ms: performance.now() - t0 };
  },
};
let chain = Promise.resolve();
self.onmessage = e => { const m = e.data; chain = chain.then(async () => { try { const r = await jobs[m.job](m); postMessage({ ...r, id: m.id }, r.glb ? [r.glb] : []); } catch (x) { postMessage({ id: m.id, error: String(x?.message || x) }); } }); };
