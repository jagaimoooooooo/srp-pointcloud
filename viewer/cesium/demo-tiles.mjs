// The 3D Tiles of the comparison in CesiumJS. They are ordinary 3D Tiles 1.1 (tileset.json and glb, meshopt or plain), only the glb are packed
// into one or two files so that the site stays small (tiles-<mode>.json: where each glb is). A subclass of Cesium's Resource hands Cesium the
// tileset.json, with a transform to the globe, and each glb from a range request. Cesium parses and decodes everything itself.
const AX = [0, 1, 2], BUSY = 48, KEEP = 64e6; // as in srp-cesium.mjs

// the bytes that came over the wire: a host such as Pages compresses JSON, and SRP and COPC are counted as sent too. null when the browser does not say
const sent = u => { const e = performance.getEntriesByName(u, 'resource').at(-1); return e?.encodedBodySize || null; };
export class TilesSource {
  // base: URL of the folder with tiles-<mode>.json. project, geoid: as for SrpSource
  static async open(base, { Cesium, project, geoid = 0, mode = 'meshopt' }) {
    const s = new TilesSource(), b = new URL(base, location.href); Object.assign(s, { Cesium, project, geoid: typeof geoid === 'function' ? geoid : () => geoid, io: { bytes: 0, reqs: 0 }, stop: new AbortController(), busy: 0, segs: new Map(), held: 0 });
    const [map, json] = await Promise.all(['', '.tileset'].map(k => s.text(new URL(`tiles-${mode}${k}.json`, b).href))); // both at once, as the other formats do since #188
    s.map = JSON.parse(map); s.files = s.map.files.map(f => new URL(f, b).href); s.where = new Map(s.map.keys.map((k, i) => [k, s.map.tiles[i]]));
    s.json = json; const T = JSON.parse(s.json), h = T.root.boundingVolume.box, o = s.map.origin, c = AX.map(a => o[a] + h[a]), C = Cesium;
    s.toWorld = C.Transforms.eastNorthUpToFixedFrame(s.place(...c)); s.toLocal = C.Matrix4.inverseTransformation(s.toWorld, new C.Matrix4());
    const P = AX.map(a => s.local(...c.map((v, k) => v + (a === k ? 1 : 0)))), M = AX.map(a => s.local(...c.map((v, k) => v - (a === k ? 1 : 0)))), J = AX.map(a => P[a].map((v, i) => (v - M[a][i]) / 2)), mid = s.local(...c);
    // tileset coordinates: metres from the corner of the octree, z up (the glb are written that way, so gltfUpAxis Z). local = mid + J (p - (c - o))
    const t = AX.map(i => mid[i] - AX.reduce((q, a) => q + J[a][i] * h[a], 0)), L = new C.Matrix4(J[0][0], J[1][0], J[2][0], t[0], J[0][1], J[1][1], J[2][1], t[1], J[0][2], J[1][2], J[2][2], t[2], 0, 0, 0, 1);
    T.asset.gltfUpAxis = 'Z'; T.root.transform = C.Matrix4.toArray(C.Matrix4.multiply(s.toWorld, L, new C.Matrix4())); s.tree = T; return s; }
  async text(u) { this.io.reqs++; const r = await fetch(u, { signal: this.stop.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const t = await r.text(); this.io.bytes += sent(r.url) ?? t.length; return t; }
  async get(u, a, b) { this.io.reqs++; const r = await fetch(u, { headers: { Range: `bytes=${a}-${b - 1}` }, cache: 'no-store', signal: this.stop.signal }); if (r.status !== 206) throw new Error(r.ok ? `the server does not answer byte ranges (HTTP ${r.status})` : `HTTP ${r.status}`); const o = await r.arrayBuffer(); this.io.bytes += o.byteLength; return o; }
  // bytes that were read stay for a while, as in SrpSource: a tile that Cesium cancels and asks for again is not read twice
  // lead: the first tile, the coarsest. The others wait for it: since ranges travel side by side (no-store, as in srp-cesium.mjs, #245), on a slow line they would share it with the first and hold up the first point
  hold(k, u, a, b) { let v = this.segs.get(k); if (v) this.segs.delete(k); else { v = this.lead ? this.lead.then(() => this.get(u, a, b)) : this.get(u, a, b); this.lead ||= v.catch(() => {}); v.size = b - a; this.held += v.size; v.catch(() => { if (this.segs.get(k) === v) { this.segs.delete(k); this.held -= v.size; } }); } this.segs.set(k, v); for (const [q, o] of this.segs) { if (this.held <= KEEP || q === k) break; this.segs.delete(q); this.held -= o.size; } return v.then(x => x.slice(0)); }
  place(x, y, z) { const [lon, lat] = this.project([x, y]); return this.Cesium.Cartesian3.fromDegrees(lon, lat, z + this.geoid(lon, lat)); }
  local(x, y, z) { const C = this.Cesium, p = C.Matrix4.multiplyByPoint(this.toLocal, this.place(x, y, z), new C.Cartesian3()); return [p.x, p.y, p.z]; }
  destroy() { this.stop.abort(); }
  resource() { const s = this, { Resource } = this.Cesium, home = this.files[0].replace(/[^/]*$/, '') + 'tileset/';
    class TilesResource extends Resource {
      clone(result) { return super.clone(result ?? new TilesResource({ url: this.url, parseUrl: false })); }
      // as in SrpSource (#188): plain addresses without Cesium's URL parser
      getDerivedResource(o) { return /^\d+\/[\d_]+\.glb$/.test(o.url ?? '') && Object.keys(o).length === 1 ? new TilesResource({ url: home + o.url, parseUrl: false }) : super.getDerivedResource(o); }
      fetchJson() { return Promise.resolve(s.tree); }
      fetchArrayBuffer() { if (s.busy >= BUSY) return undefined; const [, k] = /(\d+\/\d+_\d+_\d+)\.glb$/.exec(this.url), [f, off, len] = s.where.get(k); s.busy++; return s.hold(k, s.files[f], off, off + len).finally(() => { s.busy--; }); }
    } return new TilesResource({ url: home + 'tileset.json' }); }
  // the colours of these glb are sRGB as in the LAS file, which glTF reads as linear: the custom shader turns them back, so the three formats look the same
  tileset(options = {}) { const C = this.Cesium, { pointCloudShading, ...rest } = options; return C.Cesium3DTileset.fromUrl(this.resource(), { maximumScreenSpaceError: 1.5, dynamicScreenSpaceError: false, foveatedScreenSpaceError: false, pointCloudShading: { attenuation: true, maximumAttenuation: 3, eyeDomeLighting: true, eyeDomeLightingStrength: .35, ...pointCloudShading },
    customShader: new C.CustomShader({ fragmentShaderText: 'void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) { material.diffuse = czm_srgbToLinear(material.diffuse); }' }), ...rest }); }
}
