"""lib/cesium in a real browser with the CesiumJS of node_modules: a file with a split index and an appended survey is shown
completely, every point is in its place, and a click gives the record of the source file. usage: python3 test/cesium.py"""
import asyncio, base64, json, os, re, shutil, struct, subprocess, sys, tempfile, threading, time
import numpy as np
from playwright.async_api import async_playwright
from browser import WINDOWS_CHROME, Handler, serve
from las import bomb, NATIVE as PROG, make, seal

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
HTML = """<!doctype html><div id="map" style="width:640px;height:400px"></div><script>window.CESIUM_BASE_URL='cesium/'</script><script src="cesium/Cesium.js"></script>
<script type="module">import * as M from './lib/cesium/srp-cesium.mjs'; import * as SRP from './lib/core/format.mjs'; Object.assign(window, { M, SRP });
window.viewer = new Cesium.Viewer('map', { baseLayer: false, baseLayerPicker: false, geocoder: false, timeline: false, animation: false, infoBox: false, selectionIndicator: false }); viewer.useDefaultRenderLoop = false;
window.open_ = (o = {}, file = 'a.srp') => M.SrpSource.open(file, { Cesium, project: M.japanPlane(8), geoid: 42, exact: true, ...o }); /* places are checked with the exact bits, off by default since #104 */ window.ready = true;</script>"""

# makes every tile and compares it with the decoder of lib/core: whole numbers must be equal, places within 1 mm of the exact projection
PLACES = """async opt => { const s = await open_(opt), wasm = await (await fetch('lib/core/codec.wasm')).arrayBuffer(), file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), out = { points: 0, wrong: 0, worst: 0, pages: 0, curved: 0, coarse: 0 };
 for (const [p, H] of s.parts.entries()) { const K = await SRP.createCodec(wasm); K.setModel(H.model); for (let i = 0; i < H.known.length; i++) { const nd = H.known[i]; if (nd.page) { await s.page(p, nd); out.pages++; }
  const r = K.decode(nd.seg.map((o, q) => file.subarray(o, o + nd.segLen[q])), nd.count, nd), low = SRP.readLow(H, file, nd, r.pos), k = 2 ** nd.lb; let j = 0;
  for (const part of opt.attributes === true ? ['all'] : nd.seg.keys()) { const g = await s.tile(p, nd, String(part)), dv = new DataView(g), l = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(g, 20, l))), a = J.accessors[0], f = a.componentType === 5126, w = f ? 3 : 4, P = f ? new Float32Array(g, 28 + l, 3 * a.count) : new Uint16Array(g, 28 + l, 4 * a.count), M = J.nodes[0].matrix; if (nd.A.Q) out.curved++; if (nd.grid) out.coarse++;
   for (let q = 0; q < a.count; q++, j++) { out.points++; const v = [0, 1, 2].map(c => (r.pos[j] >>> 10 * c & 1023) * k + low[3 * j + c]), x = [P[w * q], P[w * q + 1], P[w * q + 2]]; if (!nd.A.Q && x.some((y, c) => y !== v[c])) out.wrong++; if (q % 37 === 0) { const G = [0, 1, 2].map(e => M[e] * x[0] + M[4 + e] * x[1] + M[8 + e] * x[2] + M[12 + e]), T = s.local(H, ...nd.A.o.map((y, c) => y + v[c])); out.worst = Math.max(out.worst, Math.hypot(G[0] - T[0], -G[2] - T[1], G[1] - T[2])); } } } if (j !== nd.n) out.wrong++; } } s.destroy(); return out; }"""

# lets Cesium choose and load the tiles. sse close to 0: everything
SHOW = """async ([opt, sse, file]) => { const s = await open_(opt, file), t = await s.tileset({ maximumScreenSpaceError: sse, cacheBytes: 2e9 }), bad = []; t.tileFailed.addEventListener(e => bad.push(e.message)); viewer.scene.primitives.removeAll(); viewer.scene.primitives.add(t); viewer.camera.flyToBoundingSphere(t.boundingSphere, { duration: 0, offset: new Cesium.HeadingPitchRange(0, -1.2, t.boundingSphere.radius * 3) });
 const end = performance.now() + 60000; let calm = 0; while (calm < 5 && performance.now() < end) { viewer.render(); await new Promise(r => setTimeout(r, 5)); calm = t.tilesLoaded && !s.busy ? calm + 1 : 0; } Object.assign(window, { s, t }); return { shown: t.statistics.numberOfPointsSelected, total: s.parts.reduce((n, H) => n + H.points, 0), layers: s.parts.flatMap(H => H.info.layers.map(l => l.name)), done: calm >= 5, bad }; }"""

# looks at the place c from 2 m to the east, level: are the points there on the screen?
LOOK = """async ([file, c]) => { const s = await open_({}, file), H = s.parts[0], t = await s.tileset({ maximumScreenSpaceError: 1, cacheBytes: 2e9 }), bad = []; t.tileFailed.addEventListener(e => bad.push(e.message)); viewer.scene.primitives.removeAll(); viewer.scene.primitives.add(t);
 const at = s.place(H, ...c), eye = s.place(H, c[0] + 2 / H.scale[0], c[1], c[2]), C3 = Cesium.Cartesian3; viewer.camera.setView({ destination: eye, orientation: { direction: C3.normalize(C3.subtract(at, eye, new C3()), new C3()), up: C3.normalize(at, new C3()) } });
 const end = performance.now() + 60000; let calm = 0; while (calm < 5 && performance.now() < end) { viewer.render(); await new Promise(r => setTimeout(r, 5)); calm = t.tilesLoaded && !s.busy ? calm + 1 : 0; } const r = { shown: t.statistics.numberOfPointsSelected, done: calm >= 5, bad }; s.destroy(); return r; }"""

# the class alone (#4): the tiles are steps, their classes are those of the whole-node tiles, and the intensity region is never read
CLASS = """async file => { const o = { Cesium, project: M.japanPlane(8) }, open = attributes => M.SrpSource.open(file, { ...o, attributes }), whole = await open(true), alone = await open('class'), hist = {}, light = {}; let points = 0, wrong = 0, lit = 0;
  const values = g => { const l = new DataView(g).getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(g, 20, l))), v = J.bufferViews[2], n = J.accessors[2].count; return new Uint16Array(g, 28 + l + v.byteOffset, 2 * n); };
  const all = async (s, p, nd, part) => values(await s.tile(p, nd, part)), load = async (p, a, b) => { if (a.page) { await whole.page(p, a); await alone.page(p, b); }
    if (a.seg.length) { const w = await all(whole, p, a, 'all'); let i = 0; for (const k of b.seg.keys()) { const c = await all(alone, p, b, String(k)); for (let j = 0; j < c.length; j += 2, i += 2) { wrong += c[j] !== w[i]; lit += c[j + 1]; const h = p + '/' + c[j]; hist[h] = (hist[h] || 0) + 1; const q = p + '/' + w[i + 1]; light[q] = (light[q] || 0) + 1; } } wrong += i !== w.length; points += i / 2; }
    for (const [i, q] of a.kids.entries()) await load(p, q, b.kids[i]); };
  for (const [p, H] of whole.parts.entries()) for (const [i, t] of H.trees.entries()) await load(p, t[0], alone.parts[p].trees[i][0]);
  const read = alone.parts.flatMap(H => H.known).filter(q => q.styleLen && alone.segs.has(`${q.style}-${q.style + q.styleLen}`)).length; whole.destroy(); alone.destroy(); return { points, wrong, lit, read, hist, light }; }"""

# test only, in the copy of worker.mjs: a message with `die` ends or blocks the worker when its turn comes. DIE sets it on the messages that `which` picks and counts the workers that start
AT = 'const r = await jobs[m.job](m);'
HOOK = "if (m.die === 'hang') for (;;); if (m.die) { setTimeout(() => { throw new Error('killed by the test'); }); await new Promise(() => {}); } " + AT
DIE = """(() => { const post = Worker.prototype.postMessage; window.started = 0; window.which = () => null; Worker.prototype.postMessage = function (m, ...a) { if (m?.job === 'init') started++; const die = m?.job && which(m); return post.call(this, die ? { ...m, die } : m, ...a); }; })()"""
# n tiles at once while the messages picked by `which` are deadly: how each ended, how many workers started meanwhile, how many are left, and whether a tile comes afterwards
TILES = """async ([which, n, patience = 6e4]) => { const s = await open_(), H = s.parts[0]; for (let i = 0; i < H.known.length; i++) if (H.known[i].page) await s.page(0, H.known[i]); const list = H.known.filter(q => q.seg.length).slice(0, n), get = nd => s.tile(0, nd, '0').then(g => SRP.crc32(new Uint8Array(g)), x => x.message), want = []; for (const nd of list) want.push(await get(nd));
  M.SrpSource.patience = patience; window.started = 0; window.ids = list.map(q => q.id); window.which = eval(which); const got = await Promise.all(list.map(get)); window.which = () => null; const after = await get(list[0]), out = { same: got.filter((v, i) => v === want[i]).length, bad: [...new Set(got.filter(v => typeof v === 'string'))], started, pool: s.pool.length, after: after === want[0] ? 'ok' : after, waiting: s.wait.size, spoilt: !!s.bad }; M.SrpSource.patience = 6e4; s.destroy(); return out; }"""

PICK = """async () => { const out = []; for (const [p, H] of s.parts.entries()) for (const nd of H.known.filter(q => q.used).slice(0, 3)) { const wasm = await (await fetch('lib/core/codec.wasm')).arrayBuffer(), K = await SRP.createCodec(wasm); K.setModel(H.model); const file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), r = K.decode(nd.seg.map((o, q) => file.subarray(o, o + nd.segLen[q])), nd.count, nd), low = SRP.readLow(H, file, nd, r.pos), j = nd.count[0] >> 1, raw = [0, 1, 2].map(c => SRP.nodeOrigin(H, nd, c) + (r.pos[j] >>> 10 * c & 1023) * 2 ** nd.lb + low[3 * j + c]), to = s.place(H, ...raw), up = Cesium.Cartesian3.normalize(to, new Cesium.Cartesian3()), from = Cesium.Cartesian3.add(to, Cesium.Cartesian3.multiplyByScalar(up, 100, new Cesium.Cartesian3()), new Cesium.Cartesian3()), ray = new Cesium.Ray(from, Cesium.Cartesian3.negate(up, up)), h = await s.pick(ray, { angle: 1e-6 }); g = await s.tile(p, nd, '0'), l = new DataView(g).getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(g, 20, l))), lit = [...new Uint16Array(g, 28 + l + J.bufferViews[1].byteOffset + 8 * j, 3)].map(v => { v /= 65535; return Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055)); }); out.push({ want: raw, part: p, lit, got: h && { raw: h.raw, part: h.part, color: h.color, a: { intensity: h.attributes.intensity, class: h.attributes.class, source: h.attributes.source, user: h.attributes.user }, off: Cesium.Cartesian3.distance(h.position, to) } }); }
 const away = await s.pick(new Cesium.Ray(s.place(s.parts[0], 0, 0, 1e6), Cesium.Cartesian3.normalize(s.place(s.parts[0], 0, 0, 1e6), new Cesium.Cartesian3()))); return { out, away }; }"""


# slanted rays that pass many points: pick() must give the same point as a look at the exact places of all points that were loaded (#251). In each node the point with the lowest t (1 + 8 e), of these the nearest
SEEK = """async ([n, far]) => { const C = Cesium, file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), K = await SRP.createCodec(await (await fetch('lib/core/codec.wasm')).arrayBuffer()), nodes = [], bad = [], low = s.parts.flatMap(H => H.known.filter(q => q.used)); let hits = 0, dropped = 0, seed = 1; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  for (const H of s.parts) { K.setModel(H.model); for (const nd of H.known) { if (!nd.used) continue; const m = nd.count.slice(0, nd.used).reduce((a, b) => a + b, 0), { pos } = K.decode(nd.seg.slice(0, nd.used).map((o, q) => file.slice(o, o + nd.segLen[q])), nd.count.slice(0, nd.used), nd), low = SRP.decodeLow(nd.count.slice(0, nd.used).map((_, q) => { const { at, len, skip } = SRP.lowAt(H, nd, q); return { b: file.subarray(at, at + len), skip }; }), nd.count, nd.lb, nd.grid, pos), P = []; for (let j = 0; j < m; j++) { const raw = [0, 1, 2].map(c => SRP.nodeOrigin(H, nd, c) + (pos[j] >>> 10 * c & 1023) * 2 ** nd.lb + low[3 * j + c]), v = s.place(H, ...raw); P.push([raw, v.x, v.y, v.z]); } nodes.push(P); } }
  for (let i = 0; i < n; i++) { const P = nodes[Math.floor(rnd() * nodes.length)], [, x, y, z] = P[Math.floor(rnd() * P.length)], to = new C.Cartesian3(x, y, z), up = C.Cartesian3.normalize(to, new C.Cartesian3()), side = C.Cartesian3.normalize(C.Cartesian3.cross(up, new C.Cartesian3(rnd() - .5, rnd() - .5, rnd() - .5), new C.Cartesian3()), new C.Cartesian3()), dir = C.Cartesian3.normalize(C.Cartesian3.add(C.Cartesian3.negate(up, new C.Cartesian3()), C.Cartesian3.multiplyByScalar(side, 3 * rnd(), side), new C.Cartesian3()), new C.Cartesian3()), d = 10 ** (1 + 2 * rnd()), o = [x - dir.x * d, y - dir.y * d, z - dir.z * d], angle = [.0005, .004, .03][i % 3]; if (far) for (const [k, v] of s.segs) { const a = parseInt(k); if (low.some(q => a >= q.fine && a < q.fine + q.fineLen)) { s.segs.delete(k); s.held -= v.size; dropped++; } }
    let want = null; for (const Q of nodes) { let b = null; for (const [raw, x, y, z] of Q) { const u = [x - o[0], y - o[1], z - o[2]], t = u[0] * dir.x + u[1] * dir.y + u[2] * dir.z; if (t <= 0) continue; const e = Math.sqrt(Math.max(0, u[0] ** 2 + u[1] ** 2 + u[2] ** 2 - t * t)) / t; if (e <= angle && (!b || t * (1 + 8 * e) < b.s)) b = { s: t * (1 + 8 * e), t, raw }; } if (b && (!want || b.t < want.t)) want = b; }
    const got = await s.pick(new C.Ray(new C.Cartesian3(...o), dir), { angle }); if (want) hits++; if (String(got?.raw) !== String(want?.raw)) bad.push([angle, d, want, got?.raw]); }
  return { hits, bad, dropped }; }"""


# sharpen() (#114): with rough places some points are more than 0.45 pixels off (the test survey is small); afterwards none is, those that need nothing keep their place, and few bytes are read. What Cesium draws is read back from its buffer
SHARP = """async shift => { const s = await open_({ exact: false }), t = await s.tileset({ maximumScreenSpaceError: 12, cacheBytes: 2e9 }), C = Cesium, sc = viewer.scene, cam = viewer.camera, seen = new Map(), M4 = C.Matrix4, C3 = C.Cartesian3; const place = new M4(...shift ? [2, 0, 0, 5, 0, 2, 0, -7, 0, 0, 2, 11, 0, 0, 0, 1] : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); t.modelMatrix = place;
  sc.primitives.removeAll(); sc.primitives.add(t); cam.flyToBoundingSphere(t.boundingSphere, { duration: 0, offset: new C.HeadingPitchRange(.4, -.5, t.boundingSphere.radius * .6) }); t.tileVisible.addEventListener(q => seen.set(q, 1));
  const file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), K = await SRP.createCodec(await (await fetch('lib/core/codec.wasm')).arrayBuffer()), draw = async f => { const end = performance.now() + 30000; for (let calm = 0; calm < 5 && performance.now() < end;) { viewer.render(); await new Promise(r => setTimeout(r, 20)); calm = f() ? calm + 1 : 0; } };
  const look = () => { const H2 = sc.drawingBufferHeight / 2, k = H2 / Math.tan(cam.frustum.fovy / 2), W2 = sc.drawingBufferWidth / 2, px = p => { const d = C3.subtract(p, cam.positionWC, new C3()), z = C3.dot(d, cam.directionWC); return [C3.dot(d, cam.rightWC) / z * k, C3.dot(d, cam.upWC) / z * k, z]; }, r = { n: 0, over: 0, max: 0, all: [] }; seen.clear(); viewer.render();
    for (const q of seen.keys()) { const m = /(\\d+)\\/(\\d+)\\/(\\w+)\\.glb/.exec(q.content?.url || ''); if (!m) continue; const H = s.parts[m[1]], nd = H.known[m[2]], all = m[3] === 'all', i0 = all ? 0 : +m[3], i1 = all ? nd.seg.length : i0 + 1, sum = n => nd.count.slice(0, n).reduce((a, b) => a + b, 0), n0 = sum(i0), n1 = sum(i1); K.setModel(H.model);
      const d = K.decode(nd.seg.slice(0, i1).map((o, j) => file.slice(o, o + nd.segLen[j])), nd.count.slice(0, i1), nd), low = SRP.decodeLow(nd.count.slice(0, i1).map((_, j) => { const { at, len, skip } = SRP.lowAt(H, nd, j); return { b: file.subarray(at, at + len), skip }; }), nd.count, nd.lb, nd.grid, d.pos), model = q.content._model, N = model.sceneGraph.components.nodes[0], b = N.primitives[0].attributes.find(a => a.semantic === 'POSITION').buffer, raw = new Uint8Array(b.sizeInBytes); b.getBufferData(raw, 0, 0, raw.length); const wide = raw.length / (n1 - n0) > 8, V = wide ? new Float32Array(raw.buffer) : new Uint16Array(raw.buffer), w = wide ? 3 : 4, T = M4.multiply(M4.multiply(model.modelMatrix, C.Axis.Y_UP_TO_Z_UP, new M4()), N.matrix, new M4());
      for (let i = 0; i < n1 - n0; i++) { const e = px(M4.multiplyByPoint(place, s.place(H, ...[0, 1, 2].map(a => SRP.nodeOrigin(H, nd, a) + (d.pos[n0 + i] >>> 10 * a & 1023) * 2 ** nd.lb + low[3 * (n0 + i) + a])), new C3())), g = px(M4.multiplyByPoint(T, new C3(V[w * i], V[w * i + 1], V[w * i + 2]), new C3())); r.all.push(V[w * i] + ',' + V[w * i + 1] + ',' + V[w * i + 2]); if (e[2] <= 0 || Math.abs(e[0]) > W2 || Math.abs(e[1]) > H2) continue; const x = Math.hypot(g[0] - e[0], g[1] - e[1]); r.n++; if (x > .45) r.over++; r.max = Math.max(r.max, x); } } return r; };
  await draw(() => t.tilesLoaded && !s.busy); const a = look(), b0 = s.io.bytes, stop = s.sharpen(t, sc, { pixels: .45, after: 50 }); let last = performance.now(), had = b0; await draw(() => { if (s.io.bytes !== had) { had = s.io.bytes; last = performance.now(); } return performance.now() - last > 1500; }); const b = look(), read = s.io.bytes - b0, rest = async () => { last = performance.now(); await draw(() => { if (s.io.bytes !== had || !t.tilesLoaded) { had = s.io.bytes; last = performance.now(); } return performance.now() - last > 1500; }); };
  cam.frustum.fov *= .6; await rest(); const zoom = look(), few = s.few; let asked = 0; s.few = () => { asked++; return Promise.reject(new Error('no')); }; cam.moveForward(t.boundingSphere.radius * .1); await rest(); s.few = few; cam.frustum.fov /= .6; stop();
  const total = a.all.length, moved = a.all.filter((v, i) => v !== b.all[i]).length; cam.moveForward(t.boundingSphere.radius * .2); await draw(() => t.tilesLoaded && !s.busy); const b1 = s.io.bytes; await new Promise(r => setTimeout(r, 300)); viewer.render(); const quiet = s.io.bytes === b1; s.destroy(); const tiles = seen.size; delete a.all; delete b.all; delete zoom.all; return { a, b, zoom, asked, tiles, moved, total, read, fine: s.parts.reduce((q, H) => q + H.known.reduce((v, nd) => v + (nd.fineLen || 0), 0), 0), quiet }; }"""


async def old(page, p):  # in these files the class is in one block with the intensity: it is read and left out
    out = {}
    with open(os.path.join(ROOT, 'test', 'old.json')) as f:
        files = json.load(f)
    for name, data in files.items():
        with open(p('old.srp'), 'wb') as f:
            f.write(base64.b64decode(data))
        out[name] = await page.evaluate(CLASS, f'old.srp?{name}')
    return all(not r['wrong'] and not r['lit'] and r['points'] > 0 for r in out.values()), {k: r['points'] for k, r in out.items()}


class Slow:
    """writes in ten pieces, .15 s apart"""
    def __init__(self, f):
        self.f = f

    def write(self, b):
        for i in range(0, len(b), max(1, len(b) // 10)) if len(b) > 9999 else [None]:
            if i is None:
                return self.f.write(b)
            self.f.write(b[i:i + max(1, len(b) // 10)])
            self.f.flush()
            time.sleep(.15)

    def __getattr__(self, k):
        return getattr(self.f, k)


class Odd(Handler):
    """a server or a proxy that answers some requests for a byte range of the .srp file with other bytes"""
    after = wrong = asked = 0  # the requests after+1 to after+wrong get the bytes 16 further on, as many as asked for
    silent = 0  # the requests after+1 to after+silent stay without an answer, or with a part of it
    code = 0  # as many requests for codec.wasm stay without an answer
    part = slow = False  # slow: the answers come in pieces, over a longer time than `stall`
    over = threading.Event()
    header = True  # False: hidden, as from another origin without Access-Control-Expose-Headers. '*': the size of the file is not told

    def do_GET(self):
        m = re.match(r'bytes=(\d+)-(\d+)', self.headers.get('Range') or '')
        if Odd.code and 'codec.wasm?' in self.path:
            Odd.code -= 1
            return Odd.over.wait(60)
        if m:
            Odd.asked += 1
            if Odd.after < Odd.asked <= Odd.after + Odd.silent:
                if Odd.part:  # the head and a part of the bytes, then nothing
                    self.send_response(206)
                    self.send_header('Content-Range', f'bytes {m[1]}-{m[2]}/99999999')
                    self.send_header('Content-Length', str(int(m[2]) - int(m[1]) + 1))
                    self.end_headers()
                    with open(self.translate_path(self.path), 'rb') as f:
                        f.seek(int(m[1]))
                        self.wfile.write(f.read(100))
                        self.wfile.flush()
                return Odd.over.wait(60)
            if Odd.after < Odd.asked <= Odd.after + Odd.wrong:
                self.headers.replace_header('Range', f'bytes={int(m[1]) + 16}-{int(m[2]) + 16}')
        if m and Odd.slow:
            self.wfile = Slow(self.wfile)
        super().do_GET()

    def send_header(self, k, v):
        if k != 'Content-Range':
            super().send_header(k, v)
        elif Odd.header:
            super().send_header(k, re.sub(r'\d+$', '*', v) if Odd.header == '*' else v)


async def main():
    failed = []

    def check(name, ok, note=''):
        print(('ok    ' if ok else 'FAIL  ') + name, note, flush=True)
        if not ok:
            failed.append(name)

    with tempfile.TemporaryDirectory(prefix='srp-cesium-') as T:
        p = lambda name: os.path.join(T, name)
        tool = lambda name, *a: subprocess.run([PROG, *(() if name == 'convert' else (name,)), *a], check=True, capture_output=True)  # srp-convert
        recs = [make(p('a.las'), 3, 0, 1, n=69990, step=10), make(p('b.las'), 7, 0, 2, n=30000, shift=250000)]
        few = make(p('few.las'), 3, 0, 3, n=10)  # steps of 1 mm, and a.las of 1 cm: nodes with coarse axes (#70)
        recs[0] = np.concatenate([few, recs[0]])
        recs[0][10:, :12] = (recs[0][10:, :12].copy().view('<i4') * 10).view('u1').reshape(-1, 12)
        tool('convert', 'old=' + p('few.las') + ',' + p('a.las'), p('a.srp'), '--page=1')
        tool('append', p('a.srp'), 'new=' + p('b.las'))
        heap = make(p('heap.las'), 7, 0, 5, n=40000, heap=30000)
        top = heap[4000, :12].copy().view('<i4') + [0, 0, 50000]  # 50 m above the other points, as on a mast
        heap[4000:34000, :12] = top.astype('<i4').view('u1')
        with open(p('heap.las'), 'r+b') as f:
            f.seek(-heap.size, 2)
            f.write(heap.tobytes())
        tool('convert', p('heap.las'), p('heap.srp'), '--page=1')
        make(p('small.las'), 3, 0, 4, n=1000)
        tool('convert', p('small.las'), p('small.srp'))
        # no RGB, and an intensity that fits into 8 bits, here the upper ones: the file has no intensity column, the colour is the intensity (#139)
        grey = make(p('grey.las'), 1, 0, 4, n=5000)
        grey[:, 12] = 0
        with open(p('grey.las'), 'r+b') as f:
            f.seek(-grey.size, 2)
            f.write(grey.tobytes())
        tool('convert', p('grey.las'), p('grey.srp'))
        shutil.copytree(os.path.join(ROOT, 'lib'), p('lib'))
        with open(p('lib/cesium/worker.mjs'), 'r+', encoding='utf-8') as f:
            code = f.read()
            f.seek(0)
            assert AT in code
            f.write(code.replace(AT, HOOK))
        shutil.copytree(os.path.join(ROOT, 'node_modules', 'cesium', 'Build', 'Cesium'), p('cesium'))
        with open(p('index.html'), 'w', encoding='utf-8') as f:
            f.write(HTML)
        async with async_playwright() as pw:
            path = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
            browser = await pw.chromium.launch(executable_path=path, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            errors = []

            async def view(ranged=True, kind=Handler):
                page = await browser.new_page(viewport={'width': 640, 'height': 400})
                page.on('pageerror', lambda e: errors.append(str(e)))
                await page.goto(serve(T, ranged, kind))
                await page.wait_for_function('window.ready', timeout=60000)
                return page

            page = await view()
            for name, opt in (('steps', {}), ('whole nodes with attributes', {'attributes': True}), ('steps with the class', {'attributes': 'class'})):
                r = await page.evaluate(PLACES, opt)
                check(f'{name}: every point in its place', r['points'] == 100000 and not r['wrong'] and r['worst'] < .001 and r['pages'] > 0 and r['coarse'] > 0, r)
            r = await page.evaluate("""async () => { const s = await open_(), H = s.parts[0], io = s.io, page = H.known.filter(q => q.page), nd = H.known.find(q => q.seg.length && q.kids.some(k => k.page)) || H.known.find(q => q.seg.length && q.page); io.heads = [];
              await s.tile(0, nd, 0); const n = io.reqs; await Promise.all(page.map(q => q.ahead)); const m = io.reqs; for (const q of page) await s.page(0, q); s.destroy();
              const t = await open_(), G = t.parts[0], get = t.io.get, late = G.known.find(q => q.page); t.io.get = async () => { throw new Error('offline'); }; t.ahead(G, late); t.io.get = get; const again = await t.page(0, late).then(() => 'read', x => x.message); t.destroy(); return [page.length, m - n, io.reqs - m, again]; }""")
            check('index pages near a tile are read ahead, all in one request, and asked for again after an error (#67)', r[0] > 1 and r[1:] == [1, 0, 'read'], r)
            r = await page.evaluate("""async () => { const s = await open_(), page = len => ({ page: { off: 0, len }, kids: [], tree: 0 }), out = [];
              for (const len of [1000, 9e5]) { const end = page(len), chain = [end]; for (let i = 0; i < 3; i++) chain.unshift({ kids: [chain[0]], tree: 0 }); const H = { ...s.parts[0], known: chain, deep: 0 }, asked = []; s.leaf = async q => { asked.push(q); }; s.ahead(H, chain[0]); const far = asked.length; s.ahead(H, chain[2]); out.push(far, asked.length); }
              delete s.leaf; const bad = page(50), H = { ...s.parts[0], known: [bad], deep: 0 }; let n = 0; s.parts = [H]; s.io.get = async () => { n++; throw new Error('offline'); };
              s.ahead(H, bad); await new Promise(f => setTimeout(f)); s.ahead(H, bad); await new Promise(f => setTimeout(f)); out.push(n); n = 0; await s.page(0, bad).catch(() => {}); out.push(n); s.destroy(); return out; }""")
            check('a large index is read ahead only right below a tile, and a page that fails is asked for once, ahead and when needed', r == [1, 2, 0, 1, 1, 1], r)
            r = await page.evaluate(CLASS, 'a.srp')
            want = {f'{i}/{c}': int(k) for i, (rec, at, low) in enumerate(((recs[0], 15, 31), (recs[1], 16, 255))) for c, k in zip(*np.unique(rec[:, at] & low, return_counts=True))}
            check('the class alone, step by step', r['points'] == 100000 and not r['wrong'] and not r['lit'] and not r['read'] and r['hist'] == want, {k: r[k] for k in r if k not in ('hist', 'light')})
            check('the class alone, from files of versions 0.8 and 0.9', *(await old(page, p)))
            want = {f'{i}/{c}': int(k) for i, rec in enumerate(recs) for c, k in zip(*np.unique(rec[:, 12:14].copy().view('<u2'), return_counts=True))}
            check('whole nodes carry the intensity', r['light'] == want, len(want))
            r = await page.evaluate(CLASS, 'grey.srp')
            want = {f'0/{c}': int(k) for c, k in zip(*np.unique(grey[:, 12:14].copy().view('<u2'), return_counts=True))}
            check('whole nodes carry an intensity that is only in the colour', r['light'] == want and not r['wrong'] and not r['lit'], len(want))
            r = await page.evaluate(SHOW, [{}, .0001, 'heap.srp'])
            check('many points in one place: Cesium gets past the empty nodes above them (#234)', r['done'] and not r['bad'] and r['shown'] == r['total'] == 40000, r)
            r = await page.evaluate(LOOK, ['heap.srp', top.tolist()])
            check('points far above the others are there when nothing else is in view, and the others are not read (#237)', r['done'] and not r['bad'] and 29000 <= r['shown'] < 38000, r)
            r = await page.evaluate(SHOW, [{'layers': ['new']}, .0001])
            check('one layer alone', r['done'] and not r['bad'] and r['shown'] == 30000, r)
            r = await page.evaluate("""async () => { const file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), read = async (s, back) => { const H = s.parts[0], left = H.known.filter(q => q.page); if (back) left.reverse(); for (const q of left) await s.page(0, q); return H.known.filter(q => q.seg.length); }, order = l => l.map(q => q.seg[0]).join();
              const a = await open_(), la = await read(a, true); await Promise.all(la.map(q => a.tile(0, q, '0'))); const b = await open_({ from: a }), lb = await read(b), asked = b.io.reqs; let wrong = 0; for (const q of lb) { const v = await b.seg(0, q, 0); if (v.length !== q.segLen[0] || v.some((x, i) => x !== file[q.seg[0] + i])) wrong++; }
              const c = await open_({ from: a }, 'small.srp'), r = { nodes: lb.length, other: order(la) !== order(lb), wrong, asked: b.io.reqs - asked, held: b.held === [...b.segs.values()].reduce((t, v) => t + v.size, 0), strange: c.segs.size }; for (const s of [a, b, c]) s.destroy(); return r; }""")
            check('a source takes over what another one of the same file has read, and nothing of another file (#245)', r['nodes'] > 1 and r['other'] and not r['wrong'] and not r['asked'] and r['held'] and not r['strange'], r)
            shutil.copy(p('small.srp'), p('swap.srp'))
            r = [await page.evaluate("""async () => { window.was = await open_({}, 'swap.srp'); const nd = was.parts[0].known.find(q => q.seg.length); await was.tile(0, nd, '0'); window.held = async () => { const s = await open_({ from: was }, 'swap.srp'), n = s.segs.size; s.destroy(); return n; }; return await held() > 0; }""")]
            r.append(await page.evaluate("async () => { was.parts[0].dirCrc ^= 1; const n = await held(); was.parts[0].dirCrc ^= 1; return n; }"))
            os.utime(p('swap.srp'), (1, 1))
            r.append(await page.evaluate('held()'))
            check('a file replaced at the same address: nothing is taken over (#245)', r == [True, 0, 0], r)
            r = await page.evaluate("""async () => { const real = window.fetch, s = await open_(), H = s.parts[0], nd = H.known.find(q => q.page), at = nd.page, out = []; let hurt = true;
              s.segs.clear(); s.held = 0; nd.ahead = null; window.fetch = async (u, o) => { const a = await real(u, o); return hurt ? new Response(new Uint8Array((await a.arrayBuffer()).byteLength), { status: a.status, headers: a.headers }) : a; };
              try { await s.page(0, nd).then(() => out.push('read'), () => out.push('failed')); hurt = false; out.push(s.segs.has(`${at.off}-${at.off + at.len}`), s.held); await s.page(0, nd).then(() => out.push('read'), x => out.push(x.message)); } finally { window.fetch = real; }
              const n = async () => { const q = await open_({ from: s }), k = q.segs.size; q.destroy(); return k; }; const u = H.known.find(q => q.seg.length); out.push(await n() > 0); await s.run(u, { job: 'attributes', p: 0 }).then(() => out.push('read'), () => out.push('failed')); out.push(await n()); s.destroy(); return out; }""")
            check('an index page damaged on the way is asked for again, and nothing is taken over once a decoder has failed (#245)', r == ['failed', False, 0, 'read', True, 'failed', 0], r)
            r = await page.evaluate("""async () => { const real = window.fetch; let give, asked; const later = new Promise(ok => { give = ok; }), head = new Promise(ok => { asked = ok; }); window.fetch = (u, o) => { if (/a\\.srp$/.test(u)) asked(true); return real(u, o); };
              try { const p = M.SrpSource.open('a.srp', { Cesium: later, project: M.japanPlane(8) }), early = await Promise.race([head, new Promise(ok => setTimeout(ok, 10000, false))]); give(Cesium); const s = await p, t = await s.tileset(), r = [early, t instanceof Cesium.Cesium3DTileset]; t.destroy(); s.destroy(); return r; } finally { window.fetch = real; } }""")
            check('the file is read before CesiumJS is there (#244)', r == [True, True], r)
            r = await page.evaluate(SHOW, [{'attributes': 'class'}, .0001])
            check('with the class: Cesium shows all points', r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000, r)
            for shift in (False, True):
                r = await page.evaluate(SHARP, shift)
                check('sharpen(): no point on the screen is further off than asked for, the others stay, a zoom counts, a failed read is not asked for again and again, and it stops' + (', moved and scaled tileset' if shift else '') + ' (#114)', r['a']['over'] > 5 and r['b']['over'] == r['zoom']['over'] == 0 and 0 < r['asked'] <= r['tiles'] and r['a']['n'] == r['b']['n'] and 0 < r['moved'] < r['total'] and 0 < r['read'] < r['fine'] and r['quiet'], r)
            r = await page.evaluate(SHOW, [{}, 20])
            check('far away: only a part is loaded', r['done'] and not r['bad'] and 0 < r['shown'] < r['total'], r)
            r = await page.evaluate(SHOW, [{}, .0001])
            check('close: Cesium shows all points of both surveys', r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000, r)
            for far, what in ((False, 'low bits that are here already'), (True, 'low bits that have to be read')):
                r = await page.evaluate(SEEK, [60, far])
                check(f'a click finds the same point as a look at the exact places of all points, {what} (#251)', r['hits'] > 40 and not r['bad'] and (r['dropped'] > 0) == far, r)
            r = await page.evaluate(PICK)
            for q in r['out']:
                rec, g = recs[q['part']], q['got']
                ok = true = False
                if g and g['raw'] == q['want'] and g['part'] == q['part'] and g['off'] < 1e-6:
                    for b in rec[(rec[:, :12].copy().view('<i4').reshape(-1, 3) == g['raw']).all(1)]:
                        v7 = q['part'] == 1
                        ok |= g['a'] == {'intensity': struct.unpack_from('<H', b, 12)[0], 'class': int(b[16]) if v7 else int(b[15]) & 31, 'source': struct.unpack_from('<H', b, 20 if v7 else 18)[0], 'user': int(b[17])}
                        rgb = [int(v) for v in (b[31:36:2] if v7 else b[29:34:2])]  # the click gives the colour of the source, the tile one at most 2 off (#187)
                        true |= g['color'] == rgb and max(abs(x - y) for x, y in zip(q['lit'], rgb)) <= 2
                check('click', ok, q)
                check('colour of the click and of the tile', true, q)
            check('click beside the points', r['away'] is None)
            page = await view()
            await page.evaluate(DIE)
            r = await page.evaluate(TILES, ['() => null', 12])
            check('workers: nothing fails, no new worker', r == {'same': 12, 'bad': [], 'started': 0, 'pool': r['pool'], 'after': 'ok', 'waiting': 0, 'spoilt': False} and r['pool'] > 1, r)
            size = r['pool']
            r = await page.evaluate(TILES, ["(n => () => n++ ? null : 'throw')(0)", 12])
            check('a worker dies once: its jobs go to a new one', r['same'] == 12 and r['started'] == 1 and r['pool'] == size and r['waiting'] == 0 and not r['spoilt'], r)
            r = await page.evaluate(TILES, ["m => m.job === 'tile' && m.key === ids[0] && 'throw'", 12])
            check('a deadly job is given up, the others come', r['same'] == 11 and len(r['bad']) == 1 and 'killed by the test' in r['bad'][0] and r['started'] == 2 and r['pool'] == size and r['after'] == 'ok' and r['waiting'] == 0 and r['spoilt'], r)
            r = await page.evaluate(TILES, ["(n => () => n++ ? null : 'hang')(0)", 12, 4000])
            check('a worker that hangs is replaced', r['same'] == 12 and r['started'] == 1 and r['pool'] == size and r['waiting'] == 0, r)
            r = await page.evaluate(TILES, ["(n => m => m.job === 'init' || !n++ ? 'throw' : null)(0)", 12])
            check('no new worker starts: the others do the work', r['same'] == 12 and r['started'] == 3 and r['pool'] == size - 1 and r['after'] == 'ok' and r['waiting'] == 0, r)
            r = await page.evaluate(TILES, ["() => 'throw'", 12])
            check('no worker is left: every job ends with an error', r['same'] == 0 and r['pool'] == 0 and 'no decoder worker is left' in r['after'] and r['waiting'] == 0, r)
            # codec.wasm and the end of the first header answer are held back until the attributes were asked for: opening that waits for either before it asks would not end (#188)
            r = await page.evaluate("""async () => { const s0 = await open_(), at = s0.parts[0].attrOff; s0.destroy(); const get = window.fetch, seen = []; let go; const asked = new Promise(ok => { go = ok; });
              window.fetch = async (u, o) => { const code = String(u).includes('codec.wasm'), a = +/bytes=(\\d+)/.exec(o?.headers?.Range)?.[1]; seen.push(code ? 'code' : a === at ? 'attributes' : a); if (a === at) go(); const r = await get(u, o); if (code) await asked; if (a !== 0) return r;
                const b = new Uint8Array(await r.arrayBuffer()); return new Response(new ReadableStream({ async start(c) { c.enqueue(b.slice(0, 4096)); await asked; c.enqueue(b.slice(4096)); c.close(); } }), { status: r.status, headers: r.headers }); };
              try { const o = await Promise.race([open_(), new Promise(ok => setTimeout(ok, 8000))]); o?.destroy(); return [!!o, seen.length === new Set(seen).size, seen.includes('attributes')]; } finally { window.fetch = get; } }""")
            check('opening asks for the decoder, the header and the attributes without waiting for each other, each once (#188)', r == [True, True, True], r)
            r = await page.evaluate("async () => { window.which = m => m.job === 'init' && 'throw'; const x = await open_().then(() => 'opened', e => e.message); window.which = (n => m => m.job === 'init' && !n++ && 'throw')(0); const s = await open_(), v = s.pool.length; s.destroy(); window.which = () => null; return [x, v]; }")
            check('workers that do not start: open() says so, and gets over one', 'no decoder worker is left' in r[0] and r[1] == size, r)
            r = await page.evaluate("""async () => { const s = await open_(), H = s.parts[0], nd = H.known.find(q => q.seg.length), get = () => s.tile(0, nd, '0').then(() => 'read', x => x.message); window.which = () => 'throw'; while (s.pool.length) await get(); const a = await get(); window.which = () => null; const b = await get(); s.again = 0; const c = await get(), n = s.pool.length;
              const d = get(); await new Promise(ok => setTimeout(ok)); s.pool[nd.id % n].at.onmessageerror(); const e = await d; s.destroy(); return [a, b, c, n, e, await s.give(0, { job: 'tile' }).catch(x => x.message)]; }""")
            check('workers come back later, an unreadable answer is asked for again, and nothing waits after destroy()', all('no decoder worker is left' in x for x in r[:2]) and r[2:] == ['read', size, 'read', 'closed'], r)
            r = await page.evaluate("async sse => { const x = await (" + SHOW + ")([{}, sse]); window.which = (n => m => m.job === 'pick' && !n++ && 'throw')(0); return [x.done, started]; }", .0001)
            q = await page.evaluate(PICK)
            check('a click gets over a worker that dies', bool(r[0] and q['out'] and all(x['got'] and x['got']['raw'] == x['want'] for x in q['out']) and await page.evaluate('started') == r[1] + 1), len(q['out']))
            await page.evaluate("which = () => null")
            check('no errors in the page but those of the workers', all('killed by the test' in e for e in errors), errors)
            errors.clear()
            page = await view(ranged=False)
            r = await page.evaluate("open_().then(() => 'opened', x => x.message)")
            check('a server without byte ranges is reported', 'byte ranges' in r, r)
            page = await view(kind=Odd)
            with open(p('a.srp'), 'rb') as f:
                whole = f.read()
            end = struct.unpack_from('<Q', whole, 152)[0]
            for name, size in (('right behind its first part', end), ('in the header of its second part', end + 100), ('in the index of its second part', end + 300)):  # (#217)
                with open(p('cut.srp'), 'wb') as f:
                    f.write(whole[:size])
                r = await page.evaluate("open_({}, 'cut.srp').then(() => 'opened', x => x.message)")
                check(f'a file cut off {name} is reported', 'incomplete copy' in r, r)
            with open(p('cut.srp'), 'wb') as f:
                f.write(b'version https://git-lfs.github.com/spec/v1')
            r = await page.evaluate("open_({}, 'cut.srp').then(() => 'opened', x => x.message)")
            check('a short file that is not SRP is reported as such', 'not an SRP file' in r, r)
            with open(p('small.srp'), 'rb') as f:
                small = f.read()
            with open(p('cut.srp'), 'wb') as f:  # a length that is not true would lift the limits below
                f.write(seal(bytearray(small[:152] + struct.pack('<Q', 1 << 50) + small[160:]), more=False))
            r = await page.evaluate("open_({}, 'cut.srp').then(() => 'opened', x => x.message)")
            check('a part that says it is longer than the file is refused', 'incomplete copy' in r, r)
            for name, why, b in (('unpacks to far more than the part', 'larger than the part', bomb(small, 1, bytes(20 * len(small) + (1 << 20)), 1000)), ('is longer than it says', 'longer than it says', None)):  # (#229)
                if b is None:  # the length that the root says for the page below it
                    b = bomb(small, 1, bytes(99999), 1000, short=90000)
                with open(p('cut.srp'), 'wb') as f:
                    f.write(b)
                r = await page.evaluate("async () => { const s = await open_({}, 'cut.srp'), nd = s.parts[0].known.find(q => q.page); const ask = () => s.page(0, nd).then(() => 'read', x => x.message), first = await ask(); return [first, await ask()]; }")
                check(f'an index page that {name} is refused, and again when asked for again', all(why in x for x in r), r)
            for name, find in (('a step', "[nd.seg[1] + 30, () => s.tile(0, nd, '1')]"), ('the exact low bits', "[nd.fine + 1, () => s.tile(0, nd, 'all')]"), ('the class', "[nd.class + 9, () => s.tile(0, nd, 'all')]"), ('the intensity', "[nd.style + 9, () => s.tile(0, nd, 'all')]")):  # one bit (#165)
                at = f"s.parts[0].known.find(q => q.seg.length > 1)"
                byte = await page.evaluate(f"async () => {{ const s = await open_({{ attributes: true, exact: true }}), nd = {at}; return ({find})[0]; }}")
                b = bytearray(whole)
                b[byte] ^= 1
                with open(p('cut.srp'), 'wb') as f:
                    f.write(b)
                r = await page.evaluate(f"async () => {{ const s = await open_({{ attributes: true, exact: true }}, 'cut.srp'), nd = {at}; return ({find})[1]().then(() => 'read', x => x.message); }}")
                check(f'one wrong bit in {name} is reported', 'does not match its checksum' in r, r)
            # a click reads only the bytes around the points, which have no checksum of their own: the step that holds the answer is compared before the result is given
            at = "s.parts[0].known.find(q => q.seg.length > 1 && q.bit)"
            b = bytearray(whole)
            for byte in await page.evaluate(f"async () => {{ const s = await open_({{}}), nd = {at}; return nd.seg.map((_, i) => SRP.lowAt(s.parts[0], nd, i)).flatMap(q => Array.from({{ length: q.len }}, (_, i) => q.at + i)); }}"):
                b[byte] ^= 1
            with open(p('cut.srp'), 'wb') as f:
                f.write(b)
            click = f"async file => {{ const s = await open_({{}}, file), nd = {at}, H = s.parts[0]; nd.used = nd.seg.length; const to = s.place(H, ...[0, 1, 2].map(c => SRP.nodeOrigin(H, nd, c) + 512 * 2 ** nd.lb)), up = Cesium.Cartesian3.normalize(to, new Cesium.Cartesian3()), from = Cesium.Cartesian3.add(to, Cesium.Cartesian3.multiplyByScalar(up, 1000, new Cesium.Cartesian3()), new Cesium.Cartesian3()); return s.pick(new Cesium.Ray(from, Cesium.Cartesian3.negate(up, up)), {{ angle: .5 }}).then(r => r ? 'a point' : 'nothing', x => x.message); }}"
            r = [await page.evaluate(click, 'a.srp'), await page.evaluate(click, 'cut.srp')]
            check('a click on a point whose exact low bits are damaged is reported', r[0] == 'a point' and 'does not match' in r[1], r)
            for name, at in (('the header', 20), ('the table for the attributes', struct.unpack_from('<Q', whole, 200)[0] + 50)):
                b = bytearray(whole)
                b[at] ^= 1
                with open(p('cut.srp'), 'wb') as f:
                    f.write(b)
                r = await page.evaluate("open_({}, 'cut.srp').then(() => 'opened', x => x.message)")
                check(f'one wrong bit in {name} is reported', 'does not match its checksum' in r, r)
            all_of_it = SHOW.replace('60000', '20000'), [{}, .0001]
            for name, after, wrong, header in (('the file opens after one wrong answer', 0, 1, True), ('tiles come after a wrong answer', 2, 1, True), ('a server that hides Content-Range', 0, 0, False)):
                Odd.after, Odd.wrong, Odd.header, Odd.asked = after, wrong, header, 0
                r = await page.evaluate(*all_of_it)
                check(name, r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000 and Odd.asked > after + wrong, r)
            Odd.header = '*'
            r = await page.evaluate("open_({}, 'small.srp').then(s => s.parts[0].points, x => x.message)")
            check('a file below 64 KB, its size not told', r == 1000 and os.path.getsize(p('small.srp')) < 65536, r)
            Odd.after, Odd.wrong, Odd.header, Odd.asked = 0, 99, True, 0
            r = await page.evaluate("open_().then(() => 'opened', x => x.message)")
            check('other bytes than those asked for are reported', 'other bytes' in r and Odd.asked == 4, r)
            Odd.wrong = 0
            r = await page.evaluate("async () => { const s = await open_(), nd = s.parts[0].known.find(q => q.seg.length); window.one = () => s.tile(0, nd, '0').then(() => 'read', x => x.message); }")
            Odd.wrong, Odd.asked = 99, 0
            r = await page.evaluate('one()')
            check('and never become a tile', 'other bytes' in r and Odd.asked >= 4, r)
            Odd.wrong, Odd.header = 0, False  # the page cannot see that these are other bytes, but their checksum tells it (#165)
            r = await page.evaluate("async () => { const s = await open_(), nd = s.parts[0].known.find(q => q.seg.length > 1); window.one = () => s.tile(0, nd, '1').then(() => 'read', x => x.message); }")
            Odd.wrong, Odd.asked = 1, 0
            r = await page.evaluate('one()')
            check('wrong bytes without Content-Range are asked for once more', r == 'read' and Odd.asked >= 2, r)
            Odd.wrong, Odd.asked = 1, 0
            r = await page.evaluate("open_().then(() => 'opened', x => x.message)")
            check('and the start of the file', r == 'opened', r)
            Odd.header = True
            Odd.wrong, stall = 0, {'stall': .7}
            for part in (False, True):
                Odd.part, what = part, 'half an answer' if part else 'no answer'
                for name, after in (('the file opens', 0), ('all tiles come', 2)):
                    Odd.after, Odd.silent, Odd.asked = after, 1, 0
                    r = await page.evaluate(all_of_it[0], [stall, .0001])
                    check(f'{what} once: {name}', r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000, r)
                Odd.after, Odd.silent, Odd.asked = 0, 99, 0
                r = await page.evaluate("open_({ stall: .7 }).then(() => 'opened', x => x.message)")
                check(f'{what} again and again is reported', 'sent nothing' in r and Odd.asked == 4, r)
                r = await page.evaluate("""async () => { const io = new s.io.constructor(s.url, 60), t = performance.now(), x = io.raw(0, 60000).then(() => 'read', e => e.name); setTimeout(() => io.stop.abort(), 200); return [await x, performance.now() - t]; }""")
                check(f'{what}: destroy() ends it at once, and no request follows', r[0] == 'AbortError' and r[1] < 2000 and Odd.asked == 5, r)
            Odd.silent, Odd.part, Odd.asked = 1, False, 0
            r = await page.evaluate("""async () => { const io = new s.io.constructor(s.url, 30), t = performance.now(), first = io.raw(0, 9).catch(x => x.name); await new Promise(ok => setTimeout(ok, 100)); await Promise.race([io.raw(20, 29), new Promise(ok => setTimeout(ok, 5000))]); const ms = performance.now() - t; io.stop.abort(); return [ms, await first]; }""")
            check('a range does not wait for the one before it (#245)', r[0] < 2000 and r[1] == 'AbortError', r)
            Odd.silent, Odd.part, Odd.asked = 1, False, 0
            r = await page.evaluate("""async () => { const io = new s.io.constructor(s.url, .5), other = new s.io.constructor(s.url, 0), t = performance.now(); let on = true; const x = io.raw(0, 9).then(() => { on = false; return performance.now() - t; });
              await new Promise(ok => setTimeout(ok, 50)); while (on) { await other.raw(0, 9); await new Promise(ok => setTimeout(ok, 50)); } return x; }""")
            check('while other bytes come, a silent request waits longer, but not for ever', 4900 < r < 9000, r)
            Odd.code = 1
            r = await page.evaluate("new s.io.constructor(s.url, .7).load(new URL('lib/core/codec.wasm?once', location.href).href).then(b => b.length, x => x.message)")
            check('no answer once for codec.wasm', r == os.path.getsize(p('lib/core/codec.wasm')) and Odd.code == 0, r)
            Odd.silent, Odd.slow, Odd.asked = 0, True, 0
            r = await page.evaluate("async () => { const io = new s.io.constructor(s.url, .7), t = performance.now(); return [(await io.raw(0, 60000)).length, performance.now() - t]; }")
            check('a slow answer that goes on is not given up', r[0] == 60000 and r[1] > 1000 and Odd.asked == 1, r)
            Odd.slow = False
            Odd.over.set()
            check('no errors in the page', not errors, errors)
            await browser.close()
    print('failed:', failed or 'none')
    return 1 if failed else 0


sys.exit(asyncio.run(main()))
