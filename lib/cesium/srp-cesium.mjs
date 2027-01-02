// Shows .srp files in CesiumJS as it is distributed. To Cesium the file looks like ordinary 3D Tiles: a subclass of Cesium's Resource answers
// the requests of Cesium3DTileset (fetchJson, fetchArrayBuffer) with tiles that are made here, in the browser, from byte ranges of the file.
// One tile = one step (segment) of one node, so Cesium can stop between the steps of a node. Cesium decides what to load; nothing private of it is used, except by sharpen()
import * as SRP from '../core/format.mjs';
export { japanPlane } from './japan-plane.mjs';
const HEAD = 65536, GAP = 16384, RUN = 8e5, BUSY = 48, KEEP = 64e6, CURVED = 5e-4, SMOOTH = 1e-4, POOL = () => Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) / 2 | 0)), AX = [0, 1, 2];
const { inflate } = SRP;

let heard = 0; // when the last bytes of any .srp file of this page came
const short = () => new Error('the file ends too early: incomplete copy?');
// byte ranges of one file. Ranges asked for at the same moment and close together travel as one request
class Ranges {
  constructor(url, stall) { this.url = url; this.stall = Math.min(stall > 0 ? stall * 1000 : Infinity, 2 ** 31 - 1); /* the longest time of setTimeout: no limit */ this.q = []; this.reqs = this.bytes = 0; this.size = Infinity; /* of the file, as soon as an answer tells it */ this.heads = []; this.stop = new AbortController(); }
  // asks for the bytes a to e and looks at the head of the answer. Content-Range: a proxy or a cache can answer with other bytes than those asked for (#175), the same
  // number of them, so counting does not show it. From another origin the header can be hidden (no Access-Control-Expose-Headers): then only the number is checked.
  // no-store: Chrome lets only one request at a time start on a cached address, so ranges of one file would each wait a round trip for the one before (#245). Nor can the cache give a wrong answer again
  async *ask(a, e) {
    this.reqs++; yield* this.flow(this.url, { headers: { Range: `bytes=${a}-${e - 1}` }, cache: 'no-store' }, r => { const no = (text, final) => { throw Object.assign(new Error(text), { final }); };
      if (r.status === 200) no('the server does not answer byte ranges (HTTP 200)', true); if (r.status === 416) throw Object.assign(short(), { final: true }); /* nothing of the range is in the file */ if (r.status !== 206) no('HTTP ' + r.status, r.status >= 400 && r.status < 500 && r.status !== 429);
      const h = r.headers.get('content-range'), c = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(h ?? ''); if (h !== null && !(c && +c[1] === a && (+c[2] === e - 1 || (c[3] === '*' ? +c[2] < e : +c[3] < e && +c[2] === c[3] - 1)) /* the first read of a small file goes past its end */)) no(`the server sent other bytes than those asked for (asked: ${a}-${e - 1}, Content-Range: ${h})`, false); if (c && c[3] !== '*') this.size = +c[3]; this.tag ??= r.headers.get('etag') ?? r.headers.get('last-modified'); /* of the first answer: which copy of the file this is. Null when the server does not say */ }); }
  // The pieces of an answer as they arrive. An answer that stands still for `stall` ms is given up (#174); how long the whole of it takes does not matter. A request can also
  // be waiting for its turn behind others, in the browser (HTTP/1.1: six at a time) or on the line (HTTP/2), so bytes of any .srp file count as a sign of life, but not for ever
  async *flow(url, init, look) {
    const own = new AbortController(), stop = this.stop.signal, end = () => own.abort(stop.reason); let timer, since; if (stop.aborted) end(); else stop.addEventListener('abort', end);
    const tick = late => { const left = Math.min(Math.max(since, heard) + this.stall, since + 10 * this.stall) - performance.now(); if (left > 0) timer = setTimeout(tick, left); else if (late !== true) timer = setTimeout(tick, 100, true); /* the page itself may have stood still: bytes that are here go first */ else own.abort(new Error(`the server sent nothing for ${this.stall / 1000} s`)); }, wait = p => { since = performance.now(); tick(); return p.finally(() => clearTimeout(timer)); };
    try { const r = await wait(fetch(url, { ...init, signal: own.signal })); look(r); const rd = r.body.getReader(); for (;;) { heard = performance.now(); const { done, value } = await wait(rd.read()); if (done) return; yield value; } }
    finally { stop.removeEventListener('abort', end); own.abort(); } }
  // the whole answer: ask(i) makes the request, i: how many failed before. peek gets the first piece, if it holds a whole header (256 bytes), while the rest is still on its way
  async join(ask, peek) { for (let i = 0; ; i++) { try { const v = []; let n = 0; for await (const q of ask(i)) { v.push(q); n += q.length; if (peek && q.length >= 256 && v.length === 1) { peek(q); peek = null; } } const o = new Uint8Array(n); n = 0; for (const q of v) { o.set(q, n); n += q.length; } return o; } catch (x) { if (x.final || i > 2 || this.stop.signal.aborted) throw x; await new Promise(ok => setTimeout(ok, 400 * 2 ** i)); } } }
  load(url) { return this.join(i => this.flow(url, { cache: i ? 'reload' : 'default' }, r => { if (!r.ok) throw Object.assign(new Error(`${url}: HTTP ${r.status}`), { final: r.status < 500 && r.status !== 429 }); })); }
  async raw(a, b, peek) { const o = await this.join(() => this.ask(a, b), peek); this.bytes += o.length; if (o.length > b - a) throw new Error('the server sent more than was asked for'); return o; }
  // bytes that test() takes, which compares a checksum. Wrong ones are asked for once more
  sure(a, b, test) { return this.get(a, b).then(o => { try { return test(o); } catch { return this.all(a, b).then(test).catch(x => { x.final = true; throw x; }); } }); }
  async all(a, b) { const o = await this.raw(a, b); if (o.length !== b - a) throw short(); return o; }
  get(a, b) { if (a === b) return Promise.resolve(new Uint8Array(0)); for (const h of this.heads) if (a >= h.at && b <= h.at + h.data.length) return Promise.resolve(h.data.slice(a - h.at, b - h.at)); return new Promise((ok, no) => { if (!this.q.length) setTimeout(() => this.flush()); this.q.push({ a, b, ok, no }); }); }
  flush() { const q = this.q.sort((x, y) => x.a - y.a); this.q = []; while (q.length) { const g = [q.shift()], a = g[0].a; let e = g[0].b; while (q.length && q[0].a - e <= GAP && q[0].b - a <= RUN) { const x = q.shift(); g.push(x); e = Math.max(e, x.b); } this.stream(g); } }
  // one request for a run of ranges. Each range is handed over as soon as its bytes have arrived, not when the whole run has (#104); after an error the ranges
  // still missing are asked for again, as raw() does
  async stream(g, i = 0) { const a = Math.min(...g.map(x => x.a)), e = Math.max(...g.map(x => x.b)), w = [...g].sort((x, y) => x.b - y.b); let k = 0;
    try { const o = new Uint8Array(e - a); let n = 0; for await (const value of this.ask(a, e)) { if (n + value.length > o.length) throw Object.assign(new Error('the server sent more than was asked for'), { final: true }); o.set(value, n); n += value.length; this.bytes += value.length; while (k < w.length && w[k].b - a <= n) { const x = w[k++]; x.ok(o.slice(x.a - a, x.b - a)); } }
      if (k < w.length) throw Object.assign(new Error('the file ends too early: incomplete copy?'), { final: true });
    } catch (x) { const rest = w.slice(k); if (!rest.length) return; if (x.final || i > 2 || this.stop.signal.aborted) return rest.forEach(y => y.no(x)); await new Promise(ok => setTimeout(ok, 400 * 2 ** i)); this.stream(rest, i + 1); } }
}

export class SrpSource {
  static patience = 6e4; // ms without an answer after which a decoder worker with work to do counts as failed. A job takes well under a second
  // Cesium: the namespace, or a promise of it, and the file is then read while CesiumJS is still on its way (#244). project: [x, y] in file coordinates -> [longitude, latitude] in degrees, e.g. japanPlane(8).
  // project.smooth = true: it is one formula for the whole area, without kinks or local corrections (a grid of shifts has them). japanPlane() has it. Then, with a number as geoid, less has to be worked out
  // geoid: metres from the ellipsoid to height 0 of the file, a number or (longitude, latitude) -> number.
  // exact: also read the exact low bits for every tile. Off by default (#104): then only the last tile of a node with nothing below it reads them, the tile that is
  // drawn closest. Elsewhere a point is off by up to 1/2048 of the side of its node, about 6% of the gap between its points, and by more than 1 pixel for a few:
  // sharpen() moves those; reading them everywhere made the first point on a slow line twice as late. pick() reads them for the point it finds.
  // attributes: put class and intensity into the tiles for a CustomShader (attributes.class_intensity). true: both, and a tile is then a whole node. 'class': the class
  // alone, the intensity is 0; the tiles stay steps, and from version 0.10 on only the few bytes of the class are read (#4)
  // layers: names of the layers to show (default: all)
  // stall: seconds without any data after which a request is given up and sent again, three times at most. 0: no limit
  // from: an open SrpSource of the same file. What it has read of the points and of the index pages is taken over, e.g. to change the attributes without reading them again. Not when
  // the ETag (or Last-Modified) or the directory is another one: the file was replaced. Nor when something of it could not be decoded (bad): its bytes may be damaged. Keep it open until the new one is
  static async open(url, options, again = false) {
    const { Cesium, project, geoid = 0, exact = false, attributes = false, layers = null, stall = 30, from = null } = options;
    if (!Cesium || !project) throw new Error('SrpSource.open needs Cesium and project');
    const s = new SrpSource(); Object.assign(s, { Cesium, project, exact, attributes: attributes === 'class' ? 'class' : !!attributes, layers, geoid: typeof geoid === 'function' ? geoid : () => geoid, smooth: !!project.smooth && typeof geoid !== 'function', url: new URL(url, location.href).href, parts: [], busy: 0, ms: 0, points: 0, segs: new Map(), sharp: new WeakMap(), held: 0, wait: new Map(), jid: 0, pool: [], spare: new Set() }); s.io = new Ranges(s.url, stall);
    // Nothing waits for an answer it does not need (#188): every wait in turn costs a round trip, and on a slow page the frame that Cesium is drawing. The decoder travels beside the
    // header, and what the header tells of (the rest of the first read, the attributes of the model) is asked for as soon as its first bytes are here
    const quiet = q => { q.catch(() => {}); return q; }, code = quiet(s.io.load(new URL('../core/codec.wasm', import.meta.url).href)), attrs = []; quiet(Promise.resolve(Cesium)); s.hatch();
    try { for (let at = 0; ;) { // one part, or several when surveys were appended
        const end = H => Math.max(H.firstRead, H.dirOff + H.dirLen) - at, early = {}; let h = await s.io.raw(at, at + HEAD, b => { let H; try { H = SRP.readHeader(b, at); } catch { return; /* said below */ } early.H = H; if (end(H) > HEAD) early.rest = quiet(s.io.all(at + HEAD, at + end(H))); if (H.attrOff >= at + Math.max(HEAD, end(H))) early.attr = quiet(s.io.all(H.attrOff, H.attrOff + H.attrLen).then(b => inflate(SRP.table(H, b), SRP.AMODEL))); });
        if (h.length < 4 || h.length < SRP.HEADER && new DataView(h.buffer).getUint32(0, true) === SRP.MAGIC) throw short(); // other short files: readHeader says that they are not SRP
        const H = SRP.readHeader(h, at), first = end(H); if (at + H.fileLen > s.io.size) throw short(); if (early.H && (early.H.attrOff !== H.attrOff || early.H.attrLen !== H.attrLen || early.H.attrCrc !== H.attrCrc || end(early.H) !== first)) early.rest = early.attr = null; /* the header came again, from a newer file */ attrs.push(early.attr); if (first > h.length) { const more = await (h.length === HEAD && early.rest || s.io.all(at + h.length, at + first)), all = new Uint8Array(first); all.set(h); all.set(more, h.length); h = all; }
        const z = h.subarray(H.dirOff - at, H.dirOff - at + H.dirLen); if (SRP.crc32(z) !== H.dirCrc) throw Object.assign(new Error('the directory of the file is damaged'), { sum: true }); s.io.heads.push({ at, data: h }); SRP.readDirectory(H, await inflate(z, H.dirRaw)); s.parts.push(H); if (!H.next) break; at = H.next; }
      const wasm = await code, models = await Promise.all(s.parts.map(async (H, p) => ({ model: H.model, attr: await (attrs[p] ?? s.io.get(H.attrOff, H.attrOff + H.attrLen).then(b => inflate(SRP.table(H, b), SRP.AMODEL))), info: H.info })));
      s.start = { job: 'init', wasm, models }; for (let k = POOL(); k--;) s.pool.push(s.worker(0)); const ready = quiet(Promise.all(s.pool.map(w => w.ready)));
      const C = s.Cesium = await Cesium, H = s.parts[0], m = AX.map(a => (H.min[a] + H.max[a]) / 2); s.toWorld = C.Transforms.eastNorthUpToFixedFrame(s.place(H, ...m)); s.toLocal = C.Matrix4.inverseTransformation(s.toWorld, new C.Matrix4());
      await null; for (const H of s.parts) for (const nd of H.known) if (s.shown(H, nd.tree)) s.frame(H, nd); /* root() needs them: worked out while the workers start */ await ready;
      if (from && !from.bad && from.url === s.url && from.io.tag === s.io.tag && from.parts.length === s.parts.length && from.parts.every((H, p) => H.dirCrc === s.parts[p].dirCrc)) for (const [k, v] of from.segs) if (v.done) { s.segs.set(k, v); s.held += v.size; } return s;
    } catch (x) { s.destroy(); if (x.sum && !again) return SrpSource.open(url, options, true); /* wrong bytes may have come: once more */ throw x; } }
  // ---------- the decoder workers. A worker does its jobs one after the other, so the first in w.jobs is the one it is at
  // workers whose script loads while the file is opened (#188). One that fails is left out here: worker() then starts another and says why that one fails
  hatch() { try { for (let k = POOL(); k--;) { const at = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' }); this.spare.add(at); at.onerror = () => { this.spare.delete(at); at.terminate(); }; } } catch { /* as above */ } }
  // tries: how many workers in this place have failed before they were ready. After a failure the next one waits, as Ranges does: the scripts may be out of reach for a moment
  worker(tries) { const w = { jobs: new Map(), tries, early: [] }, start = () => { if (w.gone || this.dead) return; try { [w.at] = this.spare; if (w.at) this.spare.delete(w.at); else w.at = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' }); } catch (x) { return this.lost(w, x.message); }
      w.at.onerror = e => this.lost(w, e.message || 'the decoder worker did not start'); w.at.onmessageerror = () => this.lost(w, 'an answer of the decoder worker could not be read');
      w.at.onmessage = ({ data: d }) => { const m = w.jobs.get(d.id), f = this.wait.get(d.id); if (!m) return; if (d.error && m.job === 'init') return this.lost(w, d.error); w.jobs.delete(d.id); this.wait.delete(d.id); this.watch(w); this.ms += d.ms || 0; if (d.error) this.bad = true; if (!f) return; if (d.error) f.no(new Error(d.error)); else f.ok(d); };
      for (const m of w.early.splice(0)) w.at.postMessage(m); };
    w.ready = this.on(w, { ...this.start }); w.ready.catch(() => {}); if (tries) setTimeout(start, 200 * 2 ** tries); else queueMicrotask(start); return w; }
  // much too late: the page itself stood still (a sleeping computer), and the worker with it
  watch(w) { clearTimeout(w.timer); const ms = SrpSource.patience, due = performance.now() + ms; if (w.jobs.size) w.timer = setTimeout(() => performance.now() > due + 1000 ? this.watch(w) : this.lost(w, `the decoder worker did not answer for ${ms / 1000} s`), ms); }
  // A worker failed: another one takes its place and its jobs (#173). A job that a second worker fails at is given up, or it would take down one worker after the other. A place where three
  // workers in a row did not even start is given up as well; with no place left, every job ends with an error, and one that comes 5 s later tries again to start workers
  lost(w, text) { if (w.gone || this.dead) return; w.gone = true; clearTimeout(w.timer); w.at?.terminate(); console.warn(`srp-cesium: ${text}`);
    const k = this.pool.indexOf(w), jobs = [...w.jobs], tries = jobs[0]?.[1].job === 'init' ? w.tries + 1 : 0, next = tries < 3 ? this.worker(tries) : null;
    if (next) this.pool[k] = next; else { this.pool.splice(k, 1); if (!this.pool.length) { this.broken = new Error(`no decoder worker is left: ${text}`); this.again = performance.now() + 5000; } }
    for (const [i, [id, m]] of jobs.entries()) { const f = this.wait.get(id); this.wait.delete(id); if (m.job === 'init') { if (next) next.ready.then(f.ok, f.no); else if (this.pool.length) f.ok(); else f.no(this.broken); } else if (!i && m.again) { this.bad = true; f.no(new Error(text)); } else { if (!i) m.again = true; this.give(k, m).then(f.ok, f.no); } } }
  on(w, m) { return new Promise((ok, no) => { m.id = ++this.jid; if (w.at) w.at.postMessage(m); else w.early.push(m); this.wait.set(m.id, { ok, no }); w.jobs.set(m.id, m); if (w.jobs.size === 1) this.watch(w); }); }
  // k: any number, the same one goes to the same worker
  give(k, m) { if (this.dead) return Promise.reject(new Error('closed')); if (!this.pool.length) { if (performance.now() < this.again) return Promise.reject(this.broken); for (let i = POOL(); i--;) this.pool.push(this.worker(2)); } return this.on(this.pool[k % this.pool.length], m); }
  run(nd, m) { return this.give(nd.id, m); }
  destroy() { this.dead = true; this.io.stop.abort(); this.spare.forEach(at => at.terminate()); this.pool.forEach(w => { clearTimeout(w.timer); w.at?.terminate(); }); for (const f of this.wait.values()) f.no(new Error('closed')); this.wait.clear(); this.segs.clear(); }

  // ---------- where things are. Local frame: metres east, north, up round the middle of the first part
  place(H, x, y, z) { const [lon, lat] = this.project([x * H.scale[0] + H.offset[0], y * H.scale[1] + H.offset[1]]); return this.Cesium.Cartesian3.fromDegrees(lon, lat, z * H.scale[2] + H.offset[2] + this.geoid(lon, lat)); }
  local(H, x, y, z) { const C = this.Cesium, p = C.Matrix4.multiplyByPoint(this.toLocal, this.place(H, x, y, z), new C.Cartesian3()); return [p.x, p.y, p.z]; }
  // Inside a node the way from file coordinates to the globe is replaced by a Taylor series round the middle of the node: J (linear) and, for
  // nodes so large that the bend of the earth or of the map projection would show (over CURVED metres), Q (second order: xx, yy, zz, xy, xz, yz).
  // The earth bends along x and y, so xx, yy and zz, which cost nothing more than J, tell the size of all six: where they are far too small, the 12 places for the others are saved (#188)
  // Where the series of a large node (one with Q) holds for its whole branch of the tree, J and Q of the nodes below follow from it by arithmetic: on a slow page working out every node took a
  // tenth of a second while the file was opened (#246). The series is tried against eight places it was not made from, and, unless
  // project.smooth says that there are no kinks and local corrections and the geoid is a number, at the middle of every node. More than SMOOTH metres off: the node gets a series of its own
  frame(H, nd) { if (nd.A) return nd.A; if (nd.parent) this.frame(H, nd.parent); const W = nd.parent?.wide, s = 2 ** (H.rootLog2 - nd.d), h = s / 2, o = AX.map(a => SRP.nodeOrigin(H, nd, a)), size = Q => Math.hypot(...AX.map(i => Q.reduce((t, q) => t + Math.abs(q[i]), 0) * h * h)), end = (mid, J, Q, wide, bend = size(Q)) => { nd.wide = wide; return nd.A = { o, s, h, mid, J, bend, Q: bend > CURVED ? Q : null }; };
    const at = d => this.local(H, ...o.map((v, a) => v + h + (d[a] || 0) * h)), near = (p, q) => Math.hypot(...p.map((v, i) => v - q[i])) < SMOOTH;
    if (W) { const { Q } = W, c = o.map((v, a) => v + h - W.o[a] - W.h), J = [[3, 1, 4, 2], [3, 0, 5, 2], [4, 0, 5, 1]].map(([p, a, q, b], k) => W.J[k].map((v, i) => v + 2 * Q[k][i] * c[k] + Q[p][i] * c[a] + Q[q][i] * c[b])); const m = W.mid.map((v, i) => v + AX.reduce((t, a) => t + c[a] * (W.J[a][i] + J[a][i]) / 2, 0)); if (this.smooth || near(at([]), m)) return end(m, J, Q, W); }
    const mid = at([]), e = a => AX.map(b => +(a === b)), P = AX.map(a => at(e(a))), M = AX.map(a => at(e(a).map(v => -v))), J = AX.map(a => P[a].map((v, i) => (v - M[a][i]) / s)), Q = AX.map(a => P[a].map((v, i) => (v + M[a][i] - 2 * mid[i]) / 2 / (h * h))), most = 8 * size(Q); if (most < CURVED) return end(mid, J, Q, null, most);
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) { const f = (u, v) => at(AX.map(k => k === a ? u : k === b ? v : 0)), pp = f(1, 1), pm = f(1, -1), mp = f(-1, 1), mm = f(-1, -1); Q.push(pp.map((v, i) => (v - pm[i] - mp[i] + mm[i]) / 4 / (h * h))); }
    const fits = ([x, y, z]) => { const q = [x * x, y * y, z * z, x * y, x * z, y * z]; return near(at([x, y, z]), mid.map((v, i) => v + h * (J[0][i] * x + J[1][i] * y + J[2][i] * z) + h * h * q.reduce((t, u, k) => t + u * Q[k][i], 0))); };
    return end(mid, J, Q, nd.mask && [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1], [.5, .5, 0], [.5, -.5, 0], [-.5, .5, 0], [-.5, -.5, 0]].every(fits) ? { o, h, mid, J, Q } : null); }
  // zlo, zhi: the height that the box covers, in parts of the node
  box(H, nd, [zlo, zhi] = [nd.zlo, nd.zhi]) { const A = this.frame(H, nd), lo = AX.map(a => Math.max(H.min[a], A.o[a] + (a === 2 ? zlo * A.s : 0)) - A.o[a] - A.h), hi = AX.map(a => Math.min(H.max[a], A.o[a] + (a === 2 ? zhi : 1) * A.s) - A.o[a] - A.h), m = lo.map((v, a) => (v + hi[a]) / 2), r = lo.map((v, a) => Math.max(1, hi[a] - v) / 2), pad = AX.map(a => A.bend / Math.hypot(...A.J[a])); return { box: [...AX.map(i => A.mid[i] + AX.reduce((t, a) => t + A.J[a][i] * m[a], 0)), ...AX.flatMap(a => A.J[a].map(v => v * (r[a] + pad[a])))] }; }

  // ---------- the tileset
  grain(H, k) { return SRP.spacing(H, k) / .84 * H.scale[0]; }
  // The height of a node and of all below it. zlo and zhi tell only of the points of the node itself. Below a page that is not read yet: unknown, so all of it
  span(nd) { return nd.span ||= nd.page ? [0, 1] : nd.kids.reduce(([a, b], q) => { const [c, d] = this.span(q), z = q.z % 2; return [Math.min(a, (z + c) / 2), Math.max(b, (z + d) / 2)]; }, nd.n ? [nd.zlo, nd.zhi] : [1, 0]); }
  // A list: the steps of a node inside each other, in the box of its points, and what is below. Cesium does not look below a tile that is out of view (#237), so nodes that reach
  // higher or lower than these points get an empty tile of their own beside the steps. A larger box for the steps would load more of them than the view needs
  tiles(p, nd, up) { const H = this.parts[p], S = nd.seg.length, more = nd.kids.length || nd.page, end = more ? this.grain(H, 2 * nd.d + 1) : nd.spacing * H.scale[0] * 1.1, boundingVolume = this.box(H, nd), all = this.span(nd), apart = !S || all[0] < nd.zlo || all[1] > nd.zhi, around = apart && more ? this.box(H, nd, all) : boundingVolume;
    const kids = nd.page ? [{ boundingVolume: around, geometricError: end, content: { uri: `${up}${p}/${nd.id}/page.json` } }] : nd.kids.flatMap(q => this.tiles(p, q, up)), below = apart && more ? [{ boundingVolume: around, geometricError: end, children: kids }] : []; if (!S) return below;
    let t = null; for (let i = (this.attributes === true ? 1 : S) - 1; i >= 0; i--) t = { boundingVolume, geometricError: this.attributes === true || i === S - 1 ? end : this.grain(H, nd.step[i + 1] - 1), content: { uri: `${up}${p}/${nd.id}/${this.attributes === true ? 'all' : i}.glb` }, children: t ? [t] : apart ? [] : kids }; return [t, ...below]; }
  json(list, transform, geometricError) { const R = AX.map(i => Math.max(1, ...list.map(({ boundingVolume: { box: b } }) => Math.abs(b[i]) + Math.abs(b[3 + i]) + Math.abs(b[6 + i]) + Math.abs(b[9 + i])))); return { asset: { version: '1.1' }, geometricError, root: { ...(transform && { transform }), boundingVolume: { box: [0, 0, 0, R[0], 0, 0, 0, R[1], 0, 0, 0, R[2]] }, geometricError, refine: 'ADD', children: list } }; }
  shown(H, t) { return !this.layers || this.layers.includes(H.info.layers[H.info.trees[t].layer].name); }
  root() { const list = this.parts.flatMap((H, p) => H.trees.filter((_, t) => this.shown(H, t)).flatMap(t => this.tiles(p, t[0], ''))); if (!list.length) throw new Error('no layer to show'); return this.json(list, this.Cesium.Matrix4.toArray(this.toWorld), 1e7); }
  // the bytes of one index page, asked for once
  leaf(H, nd) { const at = nd.page; try { SRP.takePage(H, nd); } catch (x) { return Promise.reject(x); } return nd.ahead ||= this.hold(at.off, at.off + at.len, b => H.checked ? SRP.same(b, at.crc) : b).catch(x => { nd.ahead = null; throw x; }); }
  // a tile was made: the index pages near it are read before the view asks for them (#67), or a move would wait one more round trip for each.
  // The first of them brings all pages known by then, if they are small enough and close enough together for one request: one by one, a slow line spent more time on the requests than on their bytes.
  // Three levels below the tile, or one if the known pages are larger than one request: three would read the whole index of a very large file as soon as it is opened.
  // A page that failed here is not read ahead again, only when the view needs it
  ahead(H, nd, deep) {
    if (!H.deep) { const all = H.known.filter(q => q.page && this.shown(H, q.tree)).sort((a, b) => a.page.off - b.page.off), end = q => q.page.off + q.page.len; H.deep = all.reduce((n, q) => n + q.page.len, 0) <= RUN ? 3 : 1; H.batch = all.length && end(all.at(-1)) - all[0].page.off <= RUN && all.every((q, i) => !i || q.page.off - end(all[i - 1]) <= GAP) ? all : null; }
    deep ??= H.deep; if (nd.page) { const list = H.batch || [nd]; H.batch = null; for (const q of list) if (q.page && !q.missed) this.leaf(H, q).catch(() => { q.missed = true; }); } else if (deep) for (const q of nd.kids) this.ahead(H, q, deep - 1); }
  // deep levels of the index of a large file, read when the view needs them. Cesium takes them as an external tileset. It does not ask again for one that failed, so bytes
  // that failed while they were read ahead are asked for once more, others are not: Ranges has already tried them several times
  async page(p, nd) { const H = this.parts[p], at = nd.page; nd.sub ||= (async () => { const early = nd.ahead, b = await this.leaf(H, nd).catch(x => { if (!early || x.final || this.dead) throw x; return this.leaf(H, nd); }); SRP.readPage(H, nd.tree, nd, await inflate(b, nd.page.raw)); nd.ahead = null; for (let q = nd; q; q = q.parent) q.span = null; })().catch(x => { nd.sub = nd.ahead = null; if (at) this.drop(at.off, at.off + at.len); /* damaged on the way: the next time asks the server again */ throw x; }); await nd.sub; const list = nd.kids.flatMap(q => this.tiles(p, q, '../../')); return new TextEncoder().encode(JSON.stringify(this.json(list, null, this.grain(H, 2 * nd.d + 1)))).buffer; }

  // ---------- one tile
  // compressed bytes that were read stay for a while: a click needs those of the tiles on the screen again
  // a unit of a node: read with the checksum behind it, and compared once (#165)
  unit(H, a, len) { return this.hold(a, a + len + SRP.tail(H, len), b => SRP.unit(H, b)); }
  hold(a, b, check = o => o) { const k = `${a}-${b}`; /* the place in the file: the number of a node follows the order in which the index pages came */ let v = this.segs.get(k); if (v) this.segs.delete(k); else { v = this.io.sure(a, b, check); v.size = b - a; this.held += v.size; v.then(() => { v.done = true; }, () => { if (this.segs.get(k) === v) { this.segs.delete(k); this.held -= v.size; } }); } this.segs.set(k, v); for (const [q, o] of this.segs) { if (this.held <= KEEP || q === k) break; this.segs.delete(q); this.held -= o.size; } return v; }
  drop(a, b) { const k = `${a}-${b}`, v = this.segs.get(k); if (v) { this.segs.delete(k); this.held -= v.size; } }
  seg(p, nd, i) { return this.unit(this.parts[p], nd.seg[i], nd.segLen[i]); }
  // class and intensity, or the class alone. Files before version 0.10 have both in one block
  style(p, nd, all) { return Promise.all([nd.classLen ? this.unit(this.parts[p], nd.class, nd.classLen) : null, all || !nd.classLen ? this.unit(this.parts[p], nd.style, nd.styleLen) : null]); }
  // exact low bits of step i: { b, skip }
  low(p, nd, i) { const H = this.parts[p], { at, len, skip } = SRP.lowAt(H, nd, i); return this.unit(H, at, len).then(b => ({ b, skip })); }
  lows(p, nd, to) { return Promise.all(Array.from({ length: to }, (_, i) => this.low(p, nd, i))); }
  // the exact low bits of a few points of a node (rising stored indices), packed one after the other: from the steps that are here already, and for the others only the bytes around the
  // points. Those bytes have no checksum of their own (#165), so pick() looks at its answer again with the whole step. sharpen() does not: it only draws with them
  async few(p, nd, at) { const H = this.parts[p], bit = nd.bit, out = new Uint8Array(Math.ceil(bit * at.length / 8)), all = [], of = []; if (!bit) return out; let i = -1, n = 0, m = 0, L = null, r = null, w = 0;
    for (const j of at) { while (j >= m) { n = m; m += nd.count[++i]; L = null; } L ??= SRP.lowAt(H, nd, i); const o = L.skip + bit * (j - n), a = L.at + Math.floor(o / 8), b = L.at + Math.ceil((o + bit) / 8);
      if (this.segs.get(`${L.at}-${L.at + L.len + SRP.tail(H, L.len)}`)?.done) { if (r?.i !== i) all.push(r = { i, a: L.at, got: this.low(p, nd, i).then(q => q.b) }); } else if (r && !r.got && a - r.b <= GAP) r.b = b; else all.push(r = { a, b }); of.push([r, 8 * (L.at - r.a) + o]); }
    await Promise.all(all.map(async q => { q.got = await (q.got || this.hold(q.a, q.b)); }));
    for (const [{ got }, o] of of) for (let q = o, e = o + bit; q < e; q++, w++) out[w >> 3] |= (got[q >> 3] >> (q & 7) & 1) << (w & 7); return out; }
  // all that the attributes of a point of this node take
  rest(p, nd) { return Promise.all([Promise.all(nd.seg.map((_, i) => this.seg(p, nd, i))), this.style(p, nd, true), this.unit(this.parts[p], nd.cold, nd.coldLen)]); }
  async tile(p, nd, part, request) {
    const H = this.parts[p], whole = part === 'all', from = whole ? 0 : +part, to = whole ? nd.seg.length : from + 1, count = nd.count.slice(0, to), sum = n => count.slice(0, n).reduce((a, b) => a + b, 0), n0 = sum(from), n1 = sum(to), lb = this.exact || (!nd.kids.length && !nd.page && to === nd.seg.length) ? nd.lb : 0;
    const [parts, fine, style] = await Promise.all([Promise.all(count.map((_, i) => this.seg(p, nd, i))), lb ? whole ? this.lows(p, nd, to) : this.low(p, nd, from).then(q => [q]) : null, this.attributes ? this.style(p, nd, whole) : null]); if (request?.cancelled) throw new Error('cancelled');
    const r = await this.run(nd, { job: 'tile', p, key: nd.id, parts, count, nd: { cub: nd.cub, ax: nd.ax }, from, more: to < nd.seg.length, fine, lb, grid: nd.grid, rough: nd.lb - lb, A: this.frame(H, nd), style, intensity: whole }); this.points += n1 - n0; nd.used = Math.max(nd.used || 0, to); this.ahead(H, nd); return r.glb;
  }
  resource() { const s = this, { Resource } = this.Cesium, home = this.url.split(/[?#]/)[0] + '/', find = url => { const [, p, id, name] = /(\d+)\/(\d+)\/(\w+)\.(?:glb|json)$/.exec(url); return [+p, s.parts[p].known[id], name]; };
    class SrpResource extends Resource {
      clone(result) { return super.clone(result ?? new SrpResource({ url: this.url, parseUrl: false })); }
      // Cesium makes the address of every tile when the tileset opens. Those of root() and page() are known to be plain, so they are put together without its URL parser, which took most of that time (#188)
      getDerivedResource(o) { const m = /^(?:\.\.\/\.\.\/)?(\d+\/\d+\/\w+\.(?:glb|json))$/.exec(o.url ?? ''); return m && Object.keys(o).length === 1 ? new SrpResource({ url: home + m[1], parseUrl: false }) : super.getDerivedResource(o); }
      fetchJson() { return Promise.resolve(s.root()); }
      // undefined: too busy, Cesium sorts its wishes again and asks in one of the next frames
      fetchArrayBuffer() { if (s.busy >= BUSY) return undefined; const [p, nd, name] = find(this.url); s.busy++; return (name === 'page' ? s.page(p, nd) : s.tile(p, nd, name, this.request)).finally(() => { s.busy--; }); }
    } return new SrpResource({ url: home + 'tileset.json' }); }
  // -> Cesium3DTileset, ready for scene.primitives.add(). options: those of Cesium3DTileset. maximumScreenSpaceError is the gap between points in pixels
  tileset(options = {}) { const { pointCloudShading, ...rest } = options; return this.Cesium.Cesium3DTileset.fromUrl(this.resource(), { maximumScreenSpaceError: 1.5, dynamicScreenSpaceError: false, foveatedScreenSpaceError: false, pointCloudShading: { attenuation: true, maximumAttenuation: 3, eyeDomeLighting: true, eyeDomeLightingStrength: .35, ...pointCloudShading }, ...rest }); }

  // ---------- exact places where the rough ones show (#114)
  // Once a view is complete and has stood still for `after` ms, the points on the screen that may be drawn more than `pixels` off are moved to their exact places. Of their places only the
  // low bits are missing, and only these vertices are written: into the buffer that Cesium draws from, which is private to it. -> a function that stops it. Moved points stay moved
  sharpen(tileset, scene, { pixels = 1, after = 300 } = {}) { const { Matrix4 } = this.Cesium, busy = new Set(), draw = () => { if (!scene.isDestroyed()) scene.requestRender(); }; let seen = new Set(), last = [], done = new WeakSet(), since = Infinity, timer = 0, offs = [], told = false;
    const stop = () => { clearTimeout(timer); offs.forEach(f => f()); offs = []; }, buffer = t => t.content._model?.sceneGraph?.components?.nodes[0]?.primitives[0]?.attributes.find(a => a.semantic === 'POSITION')?.buffer;
    const frame = () => { if (this.dead || tileset.isDestroyed()) return stop(); const now = seen, { camera: { viewMatrix, frustum }, drawingBufferWidth: w, drawingBufferHeight: h } = scene; seen = new Set(); if (this.exact || !frustum.fovy || scene.mode !== 3 /* SCENE3D */ || scene.verticalExaggeration !== 1) return;
      const view = [viewMatrix, frustum.projectionMatrix, tileset.modelMatrix].flatMap(m => Matrix4.toArray(m)).concat(w, h), moved = !last.length || view.some((x, i) => Math.abs(x - last[i]) > (i % 16 > 11 ? 1e-6 : 1e-11)); /* Cesium makes a camera that stands still anew in every frame, with other last digits */ if (moved) { last = view; done = new WeakSet(); } if (moved || !tileset.tilesLoaded) { since = performance.now(); clearTimeout(timer); timer = setTimeout(draw, after + 20); /* where Cesium draws only on request */ return; } if (performance.now() - since < after) return;
      const ty = Math.tan(frustum.fovy / 2), wide = 1.01 * (1 + ty * ty * (1 + (w / h) ** 2)) * h / 2 / ty * Matrix4.getMaximumScale(tileset.modelMatrix), at = done; // a metre at distance 1, in pixels: at most, as in a corner of the screen
      for (const t of now) { if (busy.size >= 2 * (this.pool.length || 1)) break; const m = /(\d+)\/(\d+)\/(\w+)\.glb/.exec(t.content?.url || ''); if (!m || busy.has(t)) continue; const H = this.parts[m[1]], nd = H.known[m[2]], all = m[3] === 'all', from = all ? 0 : +m[3], to = all ? nd.seg.length : from + 1; if (!nd.lb || (!nd.kids.length && !nd.page && to === nd.seg.length)) continue;
        if (done.has(t.content)) continue; done.add(t.content); /* also when it fails: the next view tries again */ if (!(wide * (2 ** nd.lb - 1) / 2 * Math.hypot(...this.frame(H, nd).J.flat()) > pixels * (t._distanceToCamera || 0)) || !this.here(H, nd, to)) continue;
        let moved = this.sharp.get(t.content); if (!moved) this.sharp.set(t.content, moved = new Set()); const b = buffer(t), content = t.content; if (!b) { console.warn('sharpen(): this version of CesiumJS keeps its vertices elsewhere, the points stay as they are'); return stop(); }
        busy.add(t); this.blur(+m[1], nd, from, to, moved, tileset, scene, pixels, () => offs.length && at === done).then(r => { if (!r || !offs.length || t.content !== content || b.isDestroyed()) return; const { at, n0, to } = r, c = to.length / at.length, size = c * to.BYTES_PER_ELEMENT;
          for (let i = 0, e; i < at.length; i = e) { for (e = i + 1; e < at.length && at[e] === at[e - 1] + 1;) e++; b.copyFromArrayView(to.subarray(c * i, c * e), size * (at[i] - n0)); } for (const j of at) moved.add(j); }).catch(x => { if (!told && offs.length && !this.dead) console.warn('sharpen():', x); told = true; }).finally(() => { busy.delete(t); if (offs.length) draw(); }); } };
    offs = [tileset.tileVisible.addEventListener(t => { seen.add(t); }), scene.postRender.addEventListener(frame)]; draw(); return stop; }
  // whether the rough places of the first steps are still held (KEEP): sharpen() does not read them again
  here(H, nd, to) { return nd.seg.slice(0, to).every((a, i) => this.segs.has(`${a}-${a + nd.segLen[i] + SRP.tail(H, nd.segLen[i])}`)); }
  // the points of a tile that sharpen() has to move, and their new vertices. null: none, or the view is no longer the one it was asked for (still)
  async blur(p, nd, from, to, moved, tileset, scene, px, still) { const C = this.Cesium, H = this.parts[p], A = this.frame(H, nd), cam = scene.camera, k = scene.drawingBufferHeight / 2 / Math.tan(cam.frustum.fovy / 2), M = C.Matrix4.multiply(this.toLocal, C.Matrix4.inverse(tileset.modelMatrix, new C.Matrix4()), new C.Matrix4()), v = (f, x) => { const r = f(M, x, new C.Cartesian3()); return [r.x, r.y, r.z]; }, by = (m, x, r) => C.Cartesian3.normalize(C.Matrix4.multiplyByPointAsVector(m, x, r), r), count = nd.count.slice(0, to);
    const r = await this.run(nd, { job: 'blurred', p, count, from, nd: { cub: nd.cub, ax: nd.ax }, lb: nd.lb, A, px, k, w: scene.drawingBufferWidth / 2, h: scene.drawingBufferHeight / 2, o: v(C.Matrix4.multiplyByPoint, cam.positionWC), dir: v(by, cam.directionWC), right: v(by, cam.rightWC), up: v(by, cam.upWC), parts: await Promise.all(count.map((_, i) => this.seg(p, nd, i))) });
    const keep = [...r.at.keys()].filter(i => !moved.has(r.at[i])); if (!keep.length || !still()) return null; const at = Uint32Array.from(keep, i => r.at[i]), pos = Uint32Array.from(keep, i => r.pos[i]); const fine = await this.few(p, nd, at); if (!still()) return null;
    return { at, n0: nd.count.slice(0, from).reduce((a, b) => a + b, 0), to: (await this.run(nd, { job: 'sharp', A, pos, lb: nd.lb, grid: nd.grid, fine })).to }; }

  // ---------- the point under a ray (camera.getPickRay): exact file coordinates and every attribute, or null. Looks at the points that were loaded so
  // far, whose bytes are mostly still here; the rough places tell which points could be the answer, the exact low bits of these decide, and the attributes of that point are read, mostly at the same time. onPoint gets the same without attributes, as soon as the point is known
  async pick(ray, { angle = .004, onPoint = null } = {}) {
    const C = this.Cesium, v = (f, x) => { const r = f(this.toLocal, x, new C.Cartesian3()); return [r.x, r.y, r.z]; }, o = v(C.Matrix4.multiplyByPoint, ray.origin), dir = v(C.Matrix4.multiplyByPointAsVector, ray.direction), hit = [];
    this.parts.forEach((H, p) => { for (const nd of H.known) { if (!nd.used) continue; const { box: b } = this.box(H, nd), c = AX.map(i => b[i] - o[i]), w = (Math.hypot(...c) + Math.hypot(...b.slice(3))) * angle; let near = 0, far = Infinity; for (let a = 3; a < 12; a += 3) { const h = b.slice(a, a + 3), l = Math.hypot(...h), m = AX.reduce((t, i) => t + c[i] * h[i], 0) / l, d = AX.reduce((t, i) => t + dir[i] * h[i], 0) / l, u = (m - l - w) / d, q = (m + l + w) / d; if (Math.abs(d) < 1e-12) { if (Math.abs(m) > l + w) far = -1; } else { near = Math.max(near, Math.min(u, q)); far = Math.min(far, Math.max(u, q)); } } if (near <= far) hit.push({ p, nd, near }); } }); hit.sort((a, b) => a.near - b.near);
    // From near to far, as many nodes at a time as there are workers (#103): the rough places tell which points could be the answer and how far away it is at most (r.most), and a
    // node that starts behind that is not looked at. Then the low bits of those points are read in one go, and with them already the attributes of the node that most likely holds
    // the answer (#251). Where no point is sure to lie inside the angle (close to the camera), the exact places of the points found so far have to tell before the search goes on
    let sure = [], most = Infinity, best = null; const ask = (k, { p, nd }, m) => this.give(k, { p, lb: nd.lb, grid: nd.grid, A: this.frame(this.parts[p], nd), o, dir, angle, ...m });
    const exact = async list => { for (const [k, r] of (await Promise.all(list.map(async (q, k) => ask(k, q, { job: 'exact', at: q.at, pos: q.pos, fine: await this.few(q.p, q.nd, q.at) })))).entries()) if (r.i >= 0 && (!best || r.t < best.t)) { best = { ...r, p: list[k].p, nd: list[k].nd, pos: list[k].pos.slice(list[k].at.indexOf(r.i))[0] }; most = Math.min(most, r.t); } };
    for (let i = 0, step; i < hit.length; i += step) { step = this.pool.length || 1; const now = hit.slice(i, i + step).filter(q => q.near <= most); if (!now.length) break;
      for (const [k, r] of (await Promise.all(now.map(async (q, k) => { const count = q.nd.count.slice(0, q.nd.used); return ask(k, q, { job: 'pick', parts: await Promise.all(count.map((_, i) => this.seg(q.p, q.nd, i))), count, nd: { cub: q.nd.cub, ax: q.nd.ax } }); }))).entries()) if (r.at.length) { sure.push({ ...now[k], ...r }); most = Math.min(most, r.most); }
      if (most === Infinity && sure.length) { await exact(sure); sure = []; } }
    const list = sure.filter(q => q.from <= most), likely = [...list, ...best ? [{ ...best, guess: best.t }] : []].reduce((a, q) => q.guess < (a?.guess ?? Infinity) ? q : a, null); const last = exact(list);
    if (likely && most < Infinity) setTimeout(() => this.rest(likely.p, likely.nd).catch(() => {})); /* after the low bits, which decide the point, have been asked for */ await last;
    if (!best) return null; const { p, nd } = best, H = this.parts[p];
    const raw = AX.map(a => nd.A.o[a] + best.q[a]), point = { raw, xyz: raw.map((x, a) => x * H.scale[a] + H.offset[a]), position: this.place(H, ...raw), layer: H.info.layers[H.info.trees[nd.tree].layer].name, part: p, pointFormat: H.info.pointFormat }; onPoint?.(point);
    let step = 0; for (let m = nd.count[0]; best.i >= m; m += nd.count[step]) step++;
    const again = async () => { await this.low(p, nd, step); const at = [best.i], r = await ask(0, best, { job: 'exact', at, pos: Uint32Array.of(best.pos), fine: await this.few(p, nd, at) }); if (String(r.q) !== String(best.q)) { this.bad = true; throw new Error('the file is damaged: the point does not match the checksum of its node'); } };
    const [[parts, style, cold]] = await Promise.all([this.rest(p, nd), H.checked && nd.bit ? again() : null]), { values, color } = await this.run(nd, { job: 'attributes', p, parts, count: nd.count, nd: { cub: nd.cub, ax: nd.ax, n: nd.n }, style, cold, i: best.i });
    this.lows(p, nd, nd.used).catch(() => {}); // the next click is often close by: with these it waits for nothing
    return { ...point, color, attributes: values }; }
}
