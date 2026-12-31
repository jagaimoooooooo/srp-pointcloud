// Shows .srp files in CesiumJS as it is distributed. To Cesium the file looks like ordinary 3D Tiles: a subclass of Cesium's Resource answers
// the requests of Cesium3DTileset (fetchJson, fetchArrayBuffer) with tiles that are made here, in the browser, from byte ranges of the file.
// One tile = one step (segment) of one node, so Cesium can stop between the steps of a node. Cesium decides what to load; nothing private of it is used
import * as SRP from '../core/format.mjs';
export { japanPlane } from './japan-plane.mjs';
const GAP = 16384, RUN = 8e5, BUSY = 48, KEEP = 64e6, CURVED = 5e-4, POOL = () => Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) / 2 | 0)), AX = [0, 1, 2];
const inflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());

let heard = 0; // when the last bytes of any .srp file of this page came
// byte ranges of one file. Ranges asked for at the same moment and close together travel as one request
class Ranges {
  constructor(url, stall) { this.url = url; this.stall = Math.min(stall > 0 ? stall * 1000 : Infinity, 2 ** 31 - 1); /* the longest time of setTimeout: no limit */ this.q = []; this.reqs = this.bytes = 0; this.heads = []; this.stop = new AbortController(); }
  // asks for the bytes a to e and looks at the head of the answer. Content-Range: a proxy or a cache can answer with other bytes than those asked for (#175), the same
  // number of them, so counting does not show it. From another origin the header can be hidden (no Access-Control-Expose-Headers): then only the number is checked.
  // again: past the caches, one of them may hold the wrong answer
  async *ask(a, e, again) {
    this.reqs++; yield* this.flow(this.url, { headers: { Range: `bytes=${a}-${e - 1}` }, cache: again ? 'reload' : 'default' }, r => { const no = (text, final) => { throw Object.assign(new Error(text), { final }); };
      if (r.status === 200) no('the server does not answer byte ranges (HTTP 200)', true); if (r.status !== 206) no('HTTP ' + r.status, r.status >= 400 && r.status < 500 && r.status !== 429);
      const h = r.headers.get('content-range'), c = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(h ?? ''); if (h !== null && !(c && +c[1] === a && (+c[2] === e - 1 || (c[3] === '*' ? +c[2] < e : +c[3] < e && +c[2] === c[3] - 1)) /* the first read of a small file goes past its end */)) no(`the server sent other bytes than those asked for (asked: ${a}-${e - 1}, Content-Range: ${h})`, false); }); }
  // The pieces of an answer as they arrive. An answer that stands still for `stall` ms is given up (#174); how long the whole of it takes does not matter. A request can also
  // be waiting for its turn behind others, in the browser (HTTP/1.1: six at a time) or on the line (HTTP/2), so bytes of any .srp file count as a sign of life, but not for ever
  async *flow(url, init, look) {
    const own = new AbortController(), stop = this.stop.signal, end = () => own.abort(stop.reason); let timer, since; if (stop.aborted) end(); else stop.addEventListener('abort', end);
    const tick = late => { const left = Math.min(Math.max(since, heard) + this.stall, since + 10 * this.stall) - performance.now(); if (left > 0) timer = setTimeout(tick, left); else if (late !== true) timer = setTimeout(tick, 100, true); /* the page itself may have stood still: bytes that are here go first */ else own.abort(new Error(`the server sent nothing for ${this.stall / 1000} s`)); }, wait = p => { since = performance.now(); tick(); return p.finally(() => clearTimeout(timer)); };
    try { const r = await wait(fetch(url, { ...init, signal: own.signal })); look(r); const rd = r.body.getReader(); for (;;) { heard = performance.now(); const { done, value } = await wait(rd.read()); if (done) return; yield value; } }
    finally { stop.removeEventListener('abort', end); own.abort(); } }
  // the whole answer: ask(i) makes the request, i: how many failed before
  async join(ask) { for (let i = 0; ; i++) { try { const v = []; let n = 0; for await (const q of ask(i)) { v.push(q); n += q.length; } const o = new Uint8Array(n); n = 0; for (const q of v) { o.set(q, n); n += q.length; } return o; } catch (x) { if (x.final || i > 2 || this.stop.signal.aborted) throw x; await new Promise(ok => setTimeout(ok, 400 * 2 ** i)); } } }
  load(url) { return this.join(i => this.flow(url, { cache: i ? 'reload' : 'default' }, r => { if (!r.ok) throw Object.assign(new Error(`${url}: HTTP ${r.status}`), { final: r.status < 500 && r.status !== 429 }); })); }
  async raw(a, b) { const o = await this.join(i => this.ask(a, b, i > 0)); this.bytes += o.length; if (o.length > b - a) throw new Error('the server sent more than was asked for'); return o; }
  async all(a, b) { const o = await this.raw(a, b); if (o.length !== b - a) throw new Error('the file ends too early: incomplete copy?'); return o; }
  get(a, b) { if (a === b) return Promise.resolve(new Uint8Array(0)); for (const h of this.heads) if (a >= h.at && b <= h.at + h.data.length) return Promise.resolve(h.data.slice(a - h.at, b - h.at)); return new Promise((ok, no) => { if (!this.q.length) setTimeout(() => this.flush()); this.q.push({ a, b, ok, no }); }); }
  flush() { const q = this.q.sort((x, y) => x.a - y.a); this.q = []; while (q.length) { const g = [q.shift()], a = g[0].a; let e = g[0].b; while (q.length && q[0].a - e <= GAP && q[0].b - a <= RUN) { const x = q.shift(); g.push(x); e = Math.max(e, x.b); } this.stream(g); } }
  // one request for a run of ranges. Each range is handed over as soon as its bytes have arrived, not when the whole run has (#104); after an error the ranges
  // still missing are asked for again, as raw() does
  async stream(g, i = 0) { const a = Math.min(...g.map(x => x.a)), e = Math.max(...g.map(x => x.b)), w = [...g].sort((x, y) => x.b - y.b); let k = 0;
    try { const o = new Uint8Array(e - a); let n = 0; for await (const value of this.ask(a, e, i > 0)) { if (n + value.length > o.length) throw Object.assign(new Error('the server sent more than was asked for'), { final: true }); o.set(value, n); n += value.length; this.bytes += value.length; while (k < w.length && w[k].b - a <= n) { const x = w[k++]; x.ok(o.slice(x.a - a, x.b - a)); } }
      if (k < w.length) throw Object.assign(new Error('the file ends too early: incomplete copy?'), { final: true });
    } catch (x) { const rest = w.slice(k); if (!rest.length) return; if (x.final || i > 2 || this.stop.signal.aborted) return rest.forEach(y => y.no(x)); await new Promise(ok => setTimeout(ok, 400 * 2 ** i)); this.stream(rest, i + 1); } }
}

export class SrpSource {
  static patience = 6e4; // ms without an answer after which a decoder worker with work to do counts as failed. A job takes well under a second
  // Cesium: the namespace. project: [x, y] in file coordinates -> [longitude, latitude] in degrees, e.g. japanPlane(8).
  // geoid: metres from the ellipsoid to height 0 of the file, a number or (longitude, latitude) -> number.
  // exact: also read the exact low bits for every tile. Off by default (#104): then only the last tile of a node with nothing below it reads them, the tile that is
  // drawn closest. Elsewhere a point is off by up to 1/2048 of the side of its node, about 6% of the gap between its points, and a finer tile takes over before
  // that shows; reading them everywhere made the first point on a slow line twice as late. pick() reads them for the point it finds.
  // attributes: put class and intensity into the tiles for a CustomShader (attributes.class_intensity). true: both, and a tile is then a whole node. 'class': the class
  // alone, the intensity is 0, and the tiles stay steps, so only the points that the view needs are read. The file has both in one block of the node, which is read whole (#4)
  // layers: names of the layers to show (default: all)
  // stall: seconds without any data after which a request is given up and sent again, three times at most. 0: no limit
  static async open(url, { Cesium, project, geoid = 0, exact = false, attributes = false, layers = null, stall = 30 }) {
    if (!Cesium || !project) throw new Error('SrpSource.open needs Cesium and project');
    const s = new SrpSource(); Object.assign(s, { Cesium, project, exact, attributes: attributes === 'class' ? 'class' : !!attributes, layers, geoid: typeof geoid === 'function' ? geoid : () => geoid, url: new URL(url, location.href).href, parts: [], busy: 0, ms: 0, points: 0, segs: new Map(), sharp: new WeakSet(), fresh: new Map(), watched: new WeakSet(), stops: new Set(), sharpening: 0, unsharp: 0, held: 0, wait: new Map(), jid: 0, pool: [] }); s.io = new Ranges(s.url, stall);
    try { for (let at = 0; ;) { // one part, or several when surveys were appended
        let h = await s.io.raw(at, at + 65536); const H = SRP.readHeader(h, at), first = Math.max(H.firstRead, H.dirOff + H.dirLen) - at; if (first > h.length) { const more = await s.io.all(at + h.length, at + first), all = new Uint8Array(first); all.set(h); all.set(more, h.length); h = all; }
        const z = h.subarray(H.dirOff - at, H.dirOff - at + H.dirLen); if (SRP.crc32(z) !== H.dirCrc) throw new Error('the directory of the file is damaged'); s.io.heads.push({ at, data: h }); SRP.readDirectory(H, await inflate(z)); s.parts.push(H); if (!H.next) break; at = H.next; }
      const wasm = await s.io.load(new URL('../core/codec.wasm', import.meta.url).href), models = await Promise.all(s.parts.map(async H => ({ model: H.model, attr: await inflate(await s.io.get(H.attrOff, H.attrOff + H.attrLen)), info: H.info })));
      s.start = { job: 'init', wasm, models }; for (let k = POOL(); k--;) s.pool.push(s.worker(0)); await Promise.all(s.pool.map(w => w.ready));
      const C = Cesium, H = s.parts[0], m = AX.map(a => (H.min[a] + H.max[a]) / 2); s.toWorld = C.Transforms.eastNorthUpToFixedFrame(s.place(H, ...m)); s.toLocal = C.Matrix4.inverseTransformation(s.toWorld, new C.Matrix4()); return s;
    } catch (x) { s.destroy(); throw x; } }
  // ---------- the decoder workers. A worker does its jobs one after the other, so the first in w.jobs is the one it is at
  // tries: how many workers in this place have failed before they were ready. After a failure the next one waits, as Ranges does: the scripts may be out of reach for a moment
  worker(tries) { const w = { jobs: new Map(), tries, early: [] }, start = () => { if (w.gone || this.dead) return; try { w.at = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' }); } catch (x) { return this.lost(w, x.message); }
      w.at.onerror = e => this.lost(w, e.message || 'the decoder worker did not start'); w.at.onmessageerror = () => this.lost(w, 'an answer of the decoder worker could not be read');
      w.at.onmessage = ({ data: d }) => { const m = w.jobs.get(d.id), f = this.wait.get(d.id); if (!m) return; if (d.error && m.job === 'init') return this.lost(w, d.error); w.jobs.delete(d.id); this.wait.delete(d.id); this.watch(w); this.ms += d.ms || 0; if (!f) return; if (d.error) f.no(new Error(d.error)); else f.ok(d); };
      for (const m of w.early.splice(0)) w.at.postMessage(m); };
    w.ready = this.on(w, { ...this.start }); w.ready.catch(() => {}); if (tries) setTimeout(start, 200 * 2 ** tries); else queueMicrotask(start); return w; }
  // much too late: the page itself stood still (a sleeping computer), and the worker with it
  watch(w) { clearTimeout(w.timer); const ms = SrpSource.patience, due = performance.now() + ms; if (w.jobs.size) w.timer = setTimeout(() => performance.now() > due + 1000 ? this.watch(w) : this.lost(w, `the decoder worker did not answer for ${ms / 1000} s`), ms); }
  // A worker failed: another one takes its place and its jobs (#173). A job that a second worker fails at is given up, or it would take down one worker after the other. A place where three
  // workers in a row did not even start is given up as well; with no place left, every job ends with an error, and one that comes 5 s later tries again to start workers
  lost(w, text) { if (w.gone || this.dead) return; w.gone = true; clearTimeout(w.timer); w.at?.terminate(); console.warn(`srp-cesium: ${text}`);
    const k = this.pool.indexOf(w), jobs = [...w.jobs], tries = jobs[0]?.[1].job === 'init' ? w.tries + 1 : 0, next = tries < 3 ? this.worker(tries) : null;
    if (next) this.pool[k] = next; else { this.pool.splice(k, 1); if (!this.pool.length) { this.broken = new Error(`no decoder worker is left: ${text}`); this.again = performance.now() + 5000; } }
    for (const [i, [id, m]] of jobs.entries()) { const f = this.wait.get(id); this.wait.delete(id); if (m.job === 'init') { if (next) next.ready.then(f.ok, f.no); else if (this.pool.length) f.ok(); else f.no(this.broken); } else if (!i && m.again) f.no(new Error(text)); else { if (!i) m.again = true; this.give(k, m).then(f.ok, f.no); } } }
  on(w, m) { return new Promise((ok, no) => { m.id = ++this.jid; if (w.at) w.at.postMessage(m); else w.early.push(m); this.wait.set(m.id, { ok, no }); w.jobs.set(m.id, m); if (w.jobs.size === 1) this.watch(w); }); }
  // k: any number, the same one goes to the same worker
  give(k, m) { if (this.dead) return Promise.reject(new Error('closed')); if (!this.pool.length) { if (performance.now() < this.again) return Promise.reject(this.broken); for (let i = POOL(); i--;) this.pool.push(this.worker(2)); } return this.on(this.pool[k % this.pool.length], m); }
  run(nd, m) { return this.give(nd.id, m); }
  destroy() { this.dead = true; for (const f of this.stops) f(); this.io.stop.abort(); this.pool.forEach(w => { clearTimeout(w.timer); w.at?.terminate(); }); for (const f of this.wait.values()) f.no(new Error('closed')); this.wait.clear(); this.segs.clear(); this.fresh.clear(); }

  // ---------- where things are. Local frame: metres east, north, up round the middle of the first part
  place(H, x, y, z) { const [lon, lat] = this.project([x * H.scale[0] + H.offset[0], y * H.scale[1] + H.offset[1]]); return this.Cesium.Cartesian3.fromDegrees(lon, lat, z * H.scale[2] + H.offset[2] + this.geoid(lon, lat)); }
  local(H, x, y, z) { const C = this.Cesium, p = C.Matrix4.multiplyByPoint(this.toLocal, this.place(H, x, y, z), new C.Cartesian3()); return [p.x, p.y, p.z]; }
  // Inside a node the way from file coordinates to the globe is replaced by a Taylor series round the middle of the node: J (linear) and, for
  // nodes so large that the bend of the earth or of the map projection would show (over CURVED metres), Q (second order: xx, yy, zz, xy, xz, yz)
  frame(H, nd) { if (nd.A) return nd.A; const s = 2 ** (H.rootLog2 - nd.d), h = s / 2, o = AX.map(a => SRP.nodeOrigin(H, nd, a)), at = d => this.local(H, ...o.map((v, a) => v + h + (d[a] || 0) * h)), mid = at([]), e = a => AX.map(b => +(a === b)), P = AX.map(a => at(e(a))), M = AX.map(a => at(e(a).map(v => -v))), J = AX.map(a => P[a].map((v, i) => (v - M[a][i]) / s));
    const Q = AX.map(a => P[a].map((v, i) => (v + M[a][i] - 2 * mid[i]) / 2 / (h * h))); for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) { const f = (u, v) => at(AX.map(k => k === a ? u : k === b ? v : 0)), pp = f(1, 1), pm = f(1, -1), mp = f(-1, 1), mm = f(-1, -1); Q.push(pp.map((v, i) => (v - pm[i] - mp[i] + mm[i]) / 4 / (h * h))); }
    const bend = Math.hypot(...AX.map(i => Q.reduce((t, q) => t + Math.abs(q[i]), 0) * h * h)); return nd.A = { o, s, h, mid, J, bend, Q: bend > CURVED ? Q : null }; }
  box(H, nd) { const A = this.frame(H, nd), lo = AX.map(a => Math.max(H.min[a], A.o[a] + (a === 2 ? nd.zlo * A.s : 0)) - A.o[a] - A.h), hi = AX.map(a => Math.min(H.max[a], A.o[a] + (a === 2 ? nd.zhi : 1) * A.s) - A.o[a] - A.h), m = lo.map((v, a) => (v + hi[a]) / 2), r = lo.map((v, a) => Math.max(1, hi[a] - v) / 2), pad = AX.map(a => A.bend / Math.hypot(...A.J[a])); return { box: [...AX.map(i => A.mid[i] + AX.reduce((t, a) => t + A.J[a][i] * m[a], 0)), ...AX.flatMap(a => A.J[a].map(v => v * (r[a] + pad[a])))] }; }

  // ---------- the tileset
  grain(H, k) { return SRP.spacing(H, k) / .84 * H.scale[0]; }
  tiles(p, nd, up) { const H = this.parts[p], boundingVolume = this.box(H, nd), S = nd.seg.length, more = nd.kids.length || nd.page, end = more ? this.grain(H, 2 * nd.d + 1) : nd.spacing * H.scale[0] * 1.1;
    const kids = nd.page ? [{ boundingVolume, geometricError: end, content: { uri: `${up}${p}/${nd.id}/page.json` } }] : nd.kids.map(q => this.tiles(p, q, up)); if (!S) return { boundingVolume, geometricError: end, children: kids };
    let t = null; for (let i = (this.attributes === true ? 1 : S) - 1; i >= 0; i--) t = { boundingVolume, geometricError: this.attributes === true || i === S - 1 ? end : this.grain(H, nd.step[i + 1] - 1), content: { uri: `${up}${p}/${nd.id}/${this.attributes === true ? 'all' : i}.glb` }, children: t ? [t] : kids }; return t; }
  json(list, transform, geometricError) { const R = AX.map(i => Math.max(1, ...list.map(({ boundingVolume: { box: b } }) => Math.abs(b[i]) + Math.abs(b[3 + i]) + Math.abs(b[6 + i]) + Math.abs(b[9 + i])))); return { asset: { version: '1.1' }, geometricError, root: { ...(transform && { transform }), boundingVolume: { box: [0, 0, 0, R[0], 0, 0, 0, R[1], 0, 0, 0, R[2]] }, geometricError, refine: 'ADD', children: list } }; }
  shown(H, t) { return !this.layers || this.layers.includes(H.info.layers[H.info.trees[t].layer].name); }
  root() { const list = this.parts.flatMap((H, p) => H.trees.filter((_, t) => this.shown(H, t)).map(t => this.tiles(p, t[0], ''))); if (!list.length) throw new Error('no layer to show'); return this.json(list, this.Cesium.Matrix4.toArray(this.toWorld), 1e7); }
  // deep levels of the index of a large file, read when the view needs them. Cesium takes them as an external tileset
  async page(p, nd) { const H = this.parts[p]; nd.sub ||= (async () => { const at = nd.page; SRP.readPage(H, nd.tree, nd, await inflate(await this.io.get(at.off, at.off + at.len))); })().catch(x => { nd.sub = null; throw x; }); await nd.sub; const list = nd.kids.map(q => this.tiles(p, q, '../../')); return new TextEncoder().encode(JSON.stringify(this.json(list, null, this.grain(H, 2 * nd.d + 1)))).buffer; }

  // ---------- one tile
  // compressed bytes that were read stay for a while: a click needs those of the tiles on the screen again
  hold(k, a, b) { let v = this.segs.get(k); if (v) this.segs.delete(k); else { v = this.io.get(a, b); v.size = b - a; this.held += v.size; v.catch(() => { if (this.segs.get(k) === v) { this.segs.delete(k); this.held -= v.size; } }); } this.segs.set(k, v); for (const [q, o] of this.segs) { if (this.held <= KEEP || q === k) break; this.segs.delete(q); this.held -= o.size; } return v; }
  seg(p, nd, i) { return this.hold(`${p}/${nd.id}/${i}`, nd.seg[i], nd.seg[i] + nd.segLen[i]); }
  // exact low bits of step i. They start and end inside a byte, so neighbours share one
  low(p, nd, i) { const n = nd.count.slice(0, i).reduce((a, b) => a + b, 0), bit = nd.bit; return this.hold(`${p}/${nd.id}/low${i}`, nd.fine + Math.floor(bit * n / 8), nd.fine + Math.ceil(bit * (n + nd.count[i]) / 8)); }
  async lows(p, nd, to) { const l = await Promise.all(Array.from({ length: to }, (_, i) => this.low(p, nd, i))), o = new Uint8Array(SRP.fineLen(nd.count.slice(0, to).reduce((a, b) => a + b, 0), nd.bit)); let n = 0; l.forEach((b, i) => { o.set(b, Math.floor(nd.bit * n / 8)); n += nd.count[i]; }); return o; }
  async tile(p, nd, part, request, exact = this.exact) {
    const H = this.parts[p], whole = part === 'all', from = whole ? 0 : +part, to = whole ? nd.seg.length : from + 1, count = nd.count.slice(0, to), sum = n => count.slice(0, n).reduce((a, b) => a + b, 0), n0 = sum(from), n1 = sum(to), bit = nd.bit, lb = exact || (!nd.kids.length && !nd.page && to === nd.seg.length) ? nd.lb : 0;
    const [parts, fine, style] = await Promise.all([Promise.all(count.map((_, i) => this.seg(p, nd, i))), lb ? whole ? this.lows(p, nd, to) : this.low(p, nd, from) : null, this.attributes ? this.hold(`${p}/${nd.id}/style`, nd.style, nd.style + nd.styleLen) : null]); if (request?.cancelled) throw new Error('cancelled');
    const r = await this.run(nd, { job: 'tile', p, key: nd.id, parts, count, nd: { cub: nd.cub, ax: nd.ax }, from, more: to < nd.seg.length, fine, skip: bit * n0 % 8, lb, grid: nd.grid, rough: nd.lb - lb, A: this.frame(H, nd), style, intensity: whole }); this.points += n1 - n0; nd.used = Math.max(nd.used || 0, to); return r.glb;
  }
  resource() { const s = this, { Resource } = this.Cesium, find = url => { const [, p, id, name] = /(\d+)\/(\d+)\/(\w+)\.(?:glb|json)(?:\?|$)/.exec(url); return [+p, s.parts[p].known[id], name]; };
    class SrpResource extends Resource {
      clone(result) { return super.clone(result ?? new SrpResource({ url: this.url, parseUrl: false })); }
      fetchJson() { return Promise.resolve(s.root()); }
      // undefined: too busy, Cesium sorts its wishes again and asks in one of the next frames
      fetchArrayBuffer() { const at = new URL(this.url, 'http://x').searchParams.get('expired'), glb = at && s.fresh.get(at); if (glb) { s.fresh.delete(at); return Promise.resolve(glb); } if (s.busy >= BUSY) return undefined; const [p, nd, name] = find(this.url); s.busy++; return (name === 'page' ? s.page(p, nd) : s.tile(p, nd, name, this.request)).finally(() => { s.busy--; }); }
    } return new SrpResource({ url: this.url.split(/[?#]/)[0] + '/tileset.json' }); }
  // -> Cesium3DTileset, ready for scene.primitives.add(). options: those of Cesium3DTileset. maximumScreenSpaceError is the gap between points in pixels
  tileset(options = {}) { const { pointCloudShading, ...rest } = options; return this.Cesium.Cesium3DTileset.fromUrl(this.resource(), { maximumScreenSpaceError: 1.5, dynamicScreenSpaceError: false, foveatedScreenSpaceError: false, pointCloudShading: { attenuation: true, maximumAttenuation: 3, eyeDomeLighting: true, eyeDomeLightingStrength: .35, ...pointCloudShading }, ...rest }); }
  // Optional (#114): when a view is complete, tiles whose rough places can be off by more than `pixels` on the screen are made again with their exact low bits. It costs bytes after each
  // move, so it is not on by default. The exact tile is made first; only then the old one gets an expireDate in the past, Cesium asks for it again (with that date in the address)
  // and draws the old one until the new one is ready. So nothing that fails or is slow can take points off the screen. -> function that stops it
  sharpen(tileset, scene, { pixels = 1 } = {}) { const { Cartesian2, Cartesian3, JulianDate, Matrix4 } = this.Cesium, px = new Cartesian2(), made = new Map(), later = new WeakMap(), again = new Set(); let seen = new Set(), swap = new Set(), on = true;
    const offVisible = tileset.tileVisible.addEventListener(tile => { if (!this.sharp.has(tile) || swap.has(tile)) seen.add(tile); });
    // unloaded by Cesium: it comes back rough. This goes on after stop(), as long as the tileset lives. A tile that waits for its swap has its old content in _expiredContent as well, and
    // CesiumJS 1.148.1 forgets to clear that: it would draw the destroyed content when the tile comes back, and stop. The only private field of Cesium that lib/cesium writes
    if (!this.watched.has(tileset)) { this.watched.add(tileset); tileset.tileUnload.addEventListener(tile => { if (this.sharp.delete(tile) && tile.expireDate) { this.fresh.delete(tile.expireDate.toString()); tile.expireDate = tile._expiredContent = undefined; } }); }
    // after the frame, when tilesLoaded is that of this view: the tiles of the view itself come first
    const offFrame = scene.postRender.addEventListener(() => { if (tileset.isDestroyed()) return stop(); const now = seen; seen = new Set(); for (const t of swap) if (!now.has(t) || (!t.expireDate && tileset.tilesLoaded)) swap.delete(t);
      for (const [t, glb] of made) if (glb) { made.delete(t); if (!now.has(t)) continue; t.expireDate = JulianDate.addSeconds(JulianDate.fromDate(new Date(0)), ++this.jid, new JulianDate()); this.fresh.set(t.expireDate.toString(), glb); this.sharp.add(t); swap.add(t); }
      if (swap.size) scene.requestRender(); if (!tileset.tilesLoaded) return; const { clientWidth: w, clientHeight: h } = scene.canvas, c = scene.camera.positionCartographic; if (!w || !h || !c) return;
      const M = tileset.modelMatrix, k = Matrix4.getMaximumScale(M), at = Matrix4.multiplyByPoint(Matrix4.inverse(M, new Matrix4()), Cartesian3.fromRadians(c.longitude, c.latitude, c.height), new Cartesian3());
      for (const t of now) { if (this.sharpening >= BUSY) break; const m = /(\d+)\/(\d+)\/(\w+)\.glb/.exec(t.content?.url || ''); if (!m || this.exact || this.sharp.has(t) || made.has(t) || later.get(t) > performance.now()) continue; const H = this.parts[m[1]], nd = H.known[m[2]]; if (!nd.kids.length && !nd.page && (m[3] === 'all' || +m[3] === nd.seg.length - 1)) continue;
        scene.camera.frustum.getPixelDimensions(w, h, Math.max(1e-6, this.away(H, nd, at) * k), 1, px); if ((2 ** nd.lb - 1) / 2 * Math.max(...H.scale) * k <= pixels * px.y) continue;
        made.set(t, null); this.sharpening++; this.tile(+m[1], nd, m[3], null, true).then(glb => { if (on && made.has(t)) made.set(t, glb); }, () => { made.delete(t); this.unsharp++; if (!on) return; later.set(t, performance.now() + 1e4); const w = setTimeout(() => { again.delete(w); if (!scene.isDestroyed()) scene.requestRender(); }, 10050); again.add(w); }).finally(() => { this.sharpening--; if (on && !scene.isDestroyed()) scene.requestRender(); }); } });
    const stop = () => { on = false; offVisible(); offFrame(); made.clear(); again.forEach(clearTimeout); this.stops.delete(stop); }; this.stops.add(stop); return stop; }
  // metres from a place on the globe to the box of a node
  away(H, nd, at) { const C = this.Cesium, { x, y, z } = C.Matrix4.multiplyByPoint(this.toLocal, at, new C.Cartesian3()), { box: b } = this.box(H, nd), c = [x - b[0], y - b[1], z - b[2]]; return Math.hypot(...[3, 6, 9].map(a => { const h = b.slice(a, a + 3), l = Math.hypot(...h); return Math.max(0, Math.abs(AX.reduce((t, i) => t + c[i] * h[i], 0)) / l - l); })); }

  // ---------- the point under a ray (camera.getPickRay): exact file coordinates and every attribute, or null. Looks at the points that were loaded so
  // far, whose bytes are mostly still here; it sifts nodes with the rough places, reads the exact low bits of each node the rough places hit to find the nearest exact point, then reads that point's attributes. onPoint gets the same without attributes, as soon as the point is known
  async pick(ray, { angle = .004, onPoint = null } = {}) {
    const C = this.Cesium, v = (f, x) => { const r = f(this.toLocal, x, new C.Cartesian3()); return [r.x, r.y, r.z]; }, o = v(C.Matrix4.multiplyByPoint, ray.origin), dir = v(C.Matrix4.multiplyByPointAsVector, ray.direction), hit = [];
    this.parts.forEach((H, p) => { for (const nd of H.known) { if (!nd.used) continue; const { box: b } = this.box(H, nd), c = AX.map(i => b[i] - o[i]), w = (Math.hypot(...c) + Math.hypot(...b.slice(3))) * angle; let near = 0, far = Infinity; for (let a = 3; a < 12; a += 3) { const h = b.slice(a, a + 3), l = Math.hypot(...h), m = AX.reduce((t, i) => t + c[i] * h[i], 0) / l, d = AX.reduce((t, i) => t + dir[i] * h[i], 0) / l, u = (m - l - w) / d, q = (m + l + w) / d; if (Math.abs(d) < 1e-12) { if (Math.abs(m) > l + w) far = -1; } else { near = Math.max(near, Math.min(u, q)); far = Math.min(far, Math.max(u, q)); } } if (near <= far) hit.push({ p, nd, near, slack: .87 * 2 ** nd.lb * Math.max(...this.parts[p].scale) }); } }); hit.sort((a, b) => a.near - b.near);
    // from near to far, as many nodes at a time as there are workers (#103): the rough places only sift a node, a node with a rough hit is looked at again with the exact places,
    // and only an exact hit ends the search (a node that starts behind it cannot hold a nearer point). No exact point inside the angle: nothing
    let best = null; const look = (k, { p, nd, slack }, fine) => { const H = this.parts[p], used = nd.used; return Promise.all([Promise.all(Array.from({ length: used }, (_, i) => this.seg(p, nd, i))), fine ? this.lows(p, nd, used) : null]).then(([parts, low]) => this.give(k, { job: 'pick', p, parts, count: nd.count.slice(0, used), nd: { cub: nd.cub, ax: nd.ax }, fine: low, lb: nd.lb, grid: nd.grid, slack: fine ? 0 : slack, A: this.frame(H, nd), o, dir, angle })); };
    for (let i = 0, step; i < hit.length; i += step) { step = this.pool.length || 1; const now = hit.slice(i, i + step).filter(q => !best || q.near < best.t); if (!now.length) break;
      const rough = await Promise.all(now.map((q, k) => look(k, q, false))), sift = now.filter((q, k) => rough[k].i >= 0 && (!best || q.near < best.t));
      for (const [k, r] of (await Promise.all(sift.map((q, k) => look(k, q, true)))).entries()) if (r.i >= 0 && (!best || r.t < best.t)) best = { ...r, p: sift[k].p, nd: sift[k].nd }; }
    if (!best) return null; const { p, nd } = best, H = this.parts[p];
    const raw = AX.map(a => nd.A.o[a] + best.q[a]), point = { raw, xyz: raw.map((x, a) => x * H.scale[a] + H.offset[a]), position: this.place(H, ...raw), layer: H.info.layers[H.info.trees[nd.tree].layer].name, part: p, pointFormat: H.info.pointFormat }; onPoint?.(point);
    const [parts, style, cold] = await Promise.all([Promise.all(nd.seg.map((_, i) => this.seg(p, nd, i))), this.hold(`${p}/${nd.id}/style`, nd.style, nd.style + nd.styleLen), this.hold(`${p}/${nd.id}/cold`, nd.cold, nd.cold + nd.coldLen)]), { values, color } = await this.run(nd, { job: 'attributes', p, parts, count: nd.count, nd: { cub: nd.cub, ax: nd.ax, n: nd.n }, style, cold, i: best.i });
    return { ...point, color, attributes: values }; }
}
