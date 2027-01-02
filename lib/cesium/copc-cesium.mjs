// Shows a COPC file in CesiumJS as it is distributed, the way srp-cesium.mjs shows .srp: a subclass of Cesium's Resource answers Cesium's requests for
// tileset.json and the tiles itself, from range requests to the one file. Each node of the COPC hierarchy is one tile; its LAZ chunk is decoded by
// laz-perf in a worker and handed over as a glb with points only. What to read and when is decided by Cesium, as for any 3D Tiles.
// For the comparison of viewer/cesium/: geometric errors are the point spacing of the node (COPC spacing / 2^depth), as in the 3D Tiles of the demo.
// workers, requests at a time and bytes kept: the same as in srp-cesium.mjs, so that the comparison differs only in the format
const AX = [0, 1, 2], POOL = () => Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) / 2 | 0)), BUSY = 48, KEEP = 64e6;

export class CopcSource {
  // Cesium: the namespace. project: [x, y] in file coordinates -> [longitude, latitude] in degrees, e.g. japanPlane(8).
  // geoid: metres from the ellipsoid to height 0 of the file, a number or (longitude, latitude) -> number.
  // lazPerf: { js, wasm }, the URLs of laz-perf (createLazPerf) and its WebAssembly module
  static async open(url, { Cesium, project, geoid = 0, lazPerf }) {
    if (!Cesium || !project || !lazPerf) throw new Error('CopcSource.open needs Cesium, project and lazPerf');
    const s = new CopcSource(); Object.assign(s, { Cesium, project, geoid: typeof geoid === 'function' ? geoid : () => geoid, url: new URL(url, location.href).href, nodes: new Map(), segs: new Map(), held: 0, busy: 0, ms: 0, points: 0, wait: new Map(), jid: 0, pool: [], io: { bytes: 0, reqs: 0 }, stop: new AbortController() });
    try {
      // laz-perf and the workers get ready while the file is read, as in SrpSource (#188): the comparison is about the formats, not about the order of opening
      const code = Promise.all([lazPerf.js, lazPerf.wasm].map(async u => (await fetch(new URL(u, location.href), { signal: s.stop.signal })).arrayBuffer())); code.catch(() => {});
      s.pool = Array.from({ length: POOL() }, () => { const w = new Worker(new URL('./copc-worker.js', import.meta.url)); w.jobs = new Set(); w.onmessage = e => { const q = s.wait.get(e.data.id); s.wait.delete(e.data.id); w.jobs.delete(e.data.id); s.ms += e.data.ms || 0; if (!q) return; if (e.data.error) q.no(new Error(e.data.error)); else q.ok(e.data); }; w.onerror = e => { w.failed = new Error(e.message || 'the decoder worker did not start'); for (const id of w.jobs) { s.wait.get(id)?.no(w.failed); s.wait.delete(id); } w.jobs.clear(); }; return w; }); const ready = code.then(([js, wasm]) => Promise.all(s.pool.map(w => s.on(w, { job: 'init', js, wasm })))); ready.catch(() => {}); // told below
      // the copc info record must come first (byte 375 to 589); a file that puts it later is read again with the next 64 KiB
      let info = null; for (const n of [589, 65536]) {
      const h = await s.get(0, n), dv = new DataView(h.buffer, h.byteOffset, h.byteLength), f = o => dv.getFloat64(o, true), hs = dv.getUint16(94, true), nv = dv.getUint32(100, true);
      Object.assign(s, { pf: h[104] & 63, rl: dv.getUint16(105, true), scale: [f(131), f(139), f(147)], offset: [f(155), f(163), f(171)], lo: [f(187), f(203), f(219)], hi: [f(179), f(195), f(211)] });
      for (let i = 0, o = hs; i < nv && o + 54 <= h.length; i++) { const user = new TextDecoder().decode(h.subarray(o + 2, o + 18)).replace(/\0.*$/s, ''), id = dv.getUint16(o + 18, true), len = dv.getUint16(o + 20, true); if (user === 'copc' && id === 1 && o + 54 + 160 <= h.length) { const q = o + 54; info = { center: [f(q), f(q + 8), f(q + 16)], half: f(q + 24), spacing: f(q + 32), at: Number(dv.getBigUint64(q + 40, true)), len: Number(dv.getBigUint64(q + 48, true)) }; } o += 54 + len; }
      if (info) break; }
      if (!info) throw new Error('not a COPC file: no copc info record'); if (s.pf < 6 || s.pf > 8) throw new Error(`point format ${s.pf} is not supported`); s.info = info;
      await s.page(info.at, info.len);
      const C = Cesium, m = info.center; s.toWorld = C.Transforms.eastNorthUpToFixedFrame(s.place(...m)); s.toLocal = C.Matrix4.inverseTransformation(s.toWorld, new C.Matrix4());
      const P = AX.map(a => s.local(...m.map((v, b) => v + (a === b ? 1 : 0)))), M = AX.map(a => s.local(...m.map((v, b) => v - (a === b ? 1 : 0)))); s.J = AX.map(a => P[a].map((v, i) => (v - M[a][i]) / 2)); s.mid = s.local(...m); // file metres -> local metres, linear round the middle (the demo is 400 m wide: the second order is below 0.1 mm)
      await ready;
      return s;
    } catch (x) { s.destroy(); throw x; } }
  async get(a, b) { this.io.reqs++; const r = await fetch(this.url, { headers: { Range: `bytes=${a}-${b - 1}` }, cache: 'no-store', signal: this.stop.signal }); if (r.status !== 206) throw new Error(r.ok ? `the server does not answer byte ranges (HTTP ${r.status})` : `HTTP ${r.status}`); const o = new Uint8Array(await r.arrayBuffer()); this.io.bytes += o.length; return o; }
  // one page of the hierarchy: 32 bytes per node, a count of -1 points to another page. Cesium gets that one as an external tileset when it needs it
  async page(at, len) { const b = await this.get(at, at + len), dv = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let o = 0; o + 32 <= b.length; o += 32) { const k = [0, 4, 8, 12].map(i => dv.getInt32(o + i, true)), n = dv.getInt32(o + 28, true); this.nodes.set(k.join('-'), { k, at: Number(dv.getBigUint64(o + 16, true)), len: dv.getInt32(o + 24, true), n }); } }
  on(w, m) { return new Promise((ok, no) => { if (w.failed) return no(w.failed); /* it can fail before its first job */ m.id = ++this.jid; this.wait.set(m.id, { ok, no }); w.jobs.add(m.id); w.postMessage(m); }); }
  destroy() { this.dead = true; this.stop.abort(); this.pool.forEach(w => w.terminate()); for (const q of this.wait.values()) q.no(new Error('closed')); this.wait.clear(); }

  // ---------- where things are. Local frame: metres east, north, up round the middle of the file
  place(x, y, z) { const [lon, lat] = this.project([x, y]); return this.Cesium.Cartesian3.fromDegrees(lon, lat, z + this.geoid(lon, lat)); }
  local(x, y, z) { const C = this.Cesium, p = C.Matrix4.multiplyByPoint(this.toLocal, this.place(x, y, z), new C.Cartesian3()); return [p.x, p.y, p.z]; }
  at(d) { return AX.map(i => this.mid[i] + AX.reduce((t, a) => t + this.J[a][i] * d[a], 0)); }
  cube([d, x, y, z]) { const I = this.info, side = 2 * I.half / 2 ** d, lo = AX.map((a, i) => I.center[a] - I.half + [x, y, z][i] * side); return { side, c: lo.map(v => v + side / 2) }; }
  // the cube of the node, cut to the extent of the file in the LAS header (COPC keeps no extent per node)
  box(k) { const { side, c } = this.cube(k), lo = AX.map(a => Math.max(c[a] - side / 2, this.lo[a])), hi = AX.map(a => Math.min(c[a] + side / 2, this.hi[a])), m = lo.map((v, a) => (v + hi[a]) / 2), r = lo.map((v, a) => Math.max(.005, (hi[a] - v) / 2));
    return { box: [...this.at(m.map((v, a) => v - this.info.center[a])), ...AX.flatMap(a => this.J[a].map(v => v * r[a]))] }; }

  // ---------- the tileset
  tiles(k) { const key = k.join('-'), nd = this.nodes.get(key), [d, x, y, z] = k, kids = []; if (nd?.n < 0) return { boundingVolume: this.box(k), geometricError: this.info.spacing / 2 ** d, content: { uri: `page-${key}.json` } }; for (let c = 0; c < 8; c++) { const q = [d + 1, 2 * x + (c & 1), 2 * y + (c >> 1 & 1), 2 * z + (c >> 2)]; if (this.nodes.has(q.join('-'))) kids.push(this.tiles(q)); }
    return { boundingVolume: this.box(k), geometricError: this.info.spacing / 2 ** d, ...(nd && nd.n > 0 ? { content: { uri: `${key}.glb` } } : {}), ...(kids.length ? { children: kids } : {}) }; }
  root() { const t = this.tiles([0, 0, 0, 0]); return { asset: { version: '1.1' }, geometricError: 1e7, root: { ...t, transform: this.Cesium.Matrix4.toArray(this.toWorld), refine: 'ADD' } }; }
  async sub(key) { const nd = this.nodes.get(key); nd.sub ||= this.page(nd.at, nd.len).catch(x => { nd.sub = null; throw x; }); await nd.sub; const k = key.split('-').map(Number); return new TextEncoder().encode(JSON.stringify({ asset: { version: '1.1' }, geometricError: this.info.spacing / 2 ** k[0], root: { ...this.tiles(k), refine: 'ADD' } })).buffer; }
  // compressed bytes that were read stay for a while, as in SrpSource: a tile that Cesium cancels and asks for again is not read twice
  // lead: the first tile, the coarsest. The others wait for it: since ranges travel side by side (no-store, as in srp-cesium.mjs, #245), on a slow line they would share it with the first and hold up the first point
  hold(k, a, b) { let v = this.segs.get(k); if (v) this.segs.delete(k); else { v = this.lead ? this.lead.then(() => this.get(a, b)) : this.get(a, b); this.lead ||= v.catch(() => {}); v.size = b - a; this.held += v.size; v.catch(() => { if (this.segs.get(k) === v) { this.segs.delete(k); this.held -= v.size; } }); } this.segs.set(k, v); for (const [q, o] of this.segs) { if (this.held <= KEEP || q === k) break; this.segs.delete(q); this.held -= o.size; } return v; }
  async tile(key, request) { const nd = this.nodes.get(key), b = await this.hold(key, nd.at, nd.at + nd.len); if (request?.cancelled) throw new Error('cancelled');
    const { c } = this.cube(nd.k), r = await this.on(this.pool[this.jid % this.pool.length], { job: 'tile', b, n: nd.n, pf: this.pf, rl: this.rl, scale: this.scale, offset: this.offset, c, J: this.J, mid: this.at(c.map((v, a) => v - this.info.center[a])) }); this.points += nd.n; return r.glb; }
  resource() { const s = this, { Resource } = this.Cesium, home = this.url.split(/[?#]/)[0] + '/';
    class CopcResource extends Resource {
      clone(result) { return super.clone(result ?? new CopcResource({ url: this.url, parseUrl: false })); }
      // as in SrpSource (#188): plain addresses without Cesium's URL parser
      getDerivedResource(o) { return /^[-\w]+\.(?:glb|json)$/.test(o.url ?? '') && Object.keys(o).length === 1 ? new CopcResource({ url: home + o.url, parseUrl: false }) : super.getDerivedResource(o); }
      fetchJson() { return Promise.resolve(s.root()); }
      fetchArrayBuffer() { if (s.busy >= BUSY) return undefined; const [, page, key] = /(page-)?([-\d]+)\.(?:glb|json)$/.exec(this.url); s.busy++; return (page ? s.sub(key) : s.tile(key, this.request)).finally(() => { s.busy--; }); }
    } return new CopcResource({ url: home + 'tileset.json' }); }
  // -> Cesium3DTileset. options: those of Cesium3DTileset
  tileset(options = {}) { const { pointCloudShading, ...rest } = options; return this.Cesium.Cesium3DTileset.fromUrl(this.resource(), { maximumScreenSpaceError: 1.5, dynamicScreenSpaceError: false, foveatedScreenSpaceError: false, pointCloudShading: { attenuation: true, maximumAttenuation: 3, eyeDomeLighting: true, eyeDomeLightingStrength: .35, ...pointCloudShading }, ...rest }); }
}
