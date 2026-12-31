"""lib/cesium in a real browser with the CesiumJS of node_modules: a file with a split index and an appended survey is shown
completely, every point is in its place, and a click gives the record of the source file. usage: python3 test/cesium.py"""
import asyncio, os, re, shutil, struct, subprocess, sys, tempfile, threading, time
import numpy as np
from playwright.async_api import async_playwright
from browser import WINDOWS_CHROME, Handler, serve
from las import NATIVE as PROG, make

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
HTML = """<!doctype html><div id="map" style="width:640px;height:400px"></div><script>window.CESIUM_BASE_URL='cesium/'</script><script src="cesium/Cesium.js"></script>
<script type="module">import * as M from './lib/cesium/srp-cesium.mjs'; import * as SRP from './lib/core/format.mjs'; Object.assign(window, { M, SRP });
window.viewer = new Cesium.Viewer('map', { baseLayer: false, baseLayerPicker: false, geocoder: false, timeline: false, animation: false, infoBox: false, selectionIndicator: false }); viewer.useDefaultRenderLoop = false;
window.open_ = (o = {}, file = 'a.srp') => M.SrpSource.open(file, { Cesium, project: M.japanPlane(8), geoid: 42, exact: true, ...o }); /* places are checked with the exact bits, off by default since #104 */ window.ready = true;</script>"""

# makes every tile and compares it with the decoder of lib/core: whole numbers must be equal, places within 1 mm of the exact projection
PLACES = """async opt => { const s = await open_(opt), wasm = await (await fetch('lib/core/codec.wasm')).arrayBuffer(), file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), out = { points: 0, wrong: 0, worst: 0, pages: 0, curved: 0, coarse: 0 };
 for (const [p, H] of s.parts.entries()) { const K = await SRP.createCodec(wasm); K.setModel(H.model); for (let i = 0; i < H.known.length; i++) { const nd = H.known[i]; if (nd.page) { await s.page(p, nd); out.pages++; }
  const r = K.decode(nd.seg.map((o, q) => file.subarray(o, o + nd.segLen[q])), nd.count, nd), low = SRP.decodeFine(file.subarray(nd.fine, nd.fine + nd.fineLen), nd.n, nd.lb, nd.grid, r.pos), k = 2 ** nd.lb; let j = 0;
  for (const part of opt.attributes === true ? ['all'] : nd.seg.keys()) { const g = await s.tile(p, nd, String(part)), dv = new DataView(g), l = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(g, 20, l))), a = J.accessors[0], f = a.componentType === 5126, w = f ? 3 : 4, P = f ? new Float32Array(g, 28 + l, 3 * a.count) : new Uint16Array(g, 28 + l, 4 * a.count), M = J.nodes[0].matrix; if (nd.A.Q) out.curved++; if (nd.grid) out.coarse++;
   for (let q = 0; q < a.count; q++, j++) { out.points++; const v = [0, 1, 2].map(c => (r.pos[j] >>> 10 * c & 1023) * k + low[3 * j + c]), x = [P[w * q], P[w * q + 1], P[w * q + 2]]; if (!nd.A.Q && x.some((y, c) => y !== v[c])) out.wrong++; if (q % 37 === 0) { const G = [0, 1, 2].map(e => M[e] * x[0] + M[4 + e] * x[1] + M[8 + e] * x[2] + M[12 + e]), T = s.local(H, ...nd.A.o.map((y, c) => y + v[c])); out.worst = Math.max(out.worst, Math.hypot(G[0] - T[0], -G[2] - T[1], G[1] - T[2])); } } } if (j !== nd.n) out.wrong++; } } s.destroy(); return out; }"""

# lets Cesium choose and load the tiles. sse close to 0: everything
SHOW = """async ([opt, sse]) => { const s = await open_(opt), t = await s.tileset({ maximumScreenSpaceError: sse, cacheBytes: 2e9 }), bad = []; t.tileFailed.addEventListener(e => bad.push(e.message)); viewer.scene.primitives.removeAll(); viewer.scene.primitives.add(t); viewer.camera.flyToBoundingSphere(t.boundingSphere, { duration: 0, offset: new Cesium.HeadingPitchRange(0, -1.2, t.boundingSphere.radius * 3) });
 const end = performance.now() + 60000; let calm = 0; while (calm < 5 && performance.now() < end) { viewer.render(); await new Promise(r => setTimeout(r, 5)); calm = t.tilesLoaded && !s.busy ? calm + 1 : 0; } Object.assign(window, { s, t }); return { shown: t.statistics.numberOfPointsSelected, total: s.parts.reduce((n, H) => n + H.points, 0), layers: s.parts.flatMap(H => H.info.layers.map(l => l.name)), done: calm >= 5, bad }; }"""

# the class alone (#4): the tiles are steps without intensity, their classes are those of the whole-node tiles, which have the intensity as well
CLASS = """async file => { const o = { Cesium, project: M.japanPlane(8) }, open = attributes => M.SrpSource.open(file, { ...o, attributes }), whole = await open(true), alone = await open('class'), hist = {}, light = {}; let points = 0, wrong = 0, lit = 0;
  const values = g => { const l = new DataView(g).getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(g, 20, l))), v = J.bufferViews[2], n = J.accessors[2].count; return new Uint16Array(g, 28 + l + v.byteOffset, 2 * n); };
  const all = async (s, p, nd, part) => values(await s.tile(p, nd, part)), load = async (p, a, b) => { if (a.page) { await whole.page(p, a); await alone.page(p, b); }
    if (a.seg.length) { const w = await all(whole, p, a, 'all'); let i = 0; for (const k of b.seg.keys()) { const c = await all(alone, p, b, String(k)); for (let j = 0; j < c.length; j += 2, i += 2) { wrong += c[j] !== w[i]; lit += c[j + 1]; const h = p + '/' + c[j]; hist[h] = (hist[h] || 0) + 1; const q = p + '/' + w[i + 1]; light[q] = (light[q] || 0) + 1; } } wrong += i !== w.length; points += i / 2; }
    for (const [i, q] of a.kids.entries()) await load(p, q, b.kids[i]); };
  for (const [p, H] of whole.parts.entries()) for (const [i, t] of H.trees.entries()) await load(p, t[0], alone.parts[p].trees[i][0]);
  whole.destroy(); alone.destroy(); return { points, wrong, lit, hist, light }; }"""

PICK = """async () => { const out = []; for (const [p, H] of s.parts.entries()) for (const nd of H.known.filter(q => q.used).slice(0, 3)) { const wasm = await (await fetch('lib/core/codec.wasm')).arrayBuffer(), K = await SRP.createCodec(wasm); K.setModel(H.model); const file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), r = K.decode(nd.seg.map((o, q) => file.subarray(o, o + nd.segLen[q])), nd.count, nd), low = SRP.decodeFine(file.subarray(nd.fine, nd.fine + nd.fineLen), nd.n, nd.lb, nd.grid, r.pos), j = nd.count[0] >> 1, raw = [0, 1, 2].map(c => SRP.nodeOrigin(H, nd, c) + (r.pos[j] >>> 10 * c & 1023) * 2 ** nd.lb + low[3 * j + c]), to = s.place(H, ...raw), up = Cesium.Cartesian3.normalize(to, new Cesium.Cartesian3()), from = Cesium.Cartesian3.add(to, Cesium.Cartesian3.multiplyByScalar(up, 100, new Cesium.Cartesian3()), new Cesium.Cartesian3()), ray = new Cesium.Ray(from, Cesium.Cartesian3.negate(up, up)), h = await s.pick(ray, { angle: 1e-6 }); out.push({ want: raw, part: p, got: h && { raw: h.raw, part: h.part, a: { intensity: h.attributes.intensity, class: h.attributes.class, source: h.attributes.source, user: h.attributes.user }, off: Cesium.Cartesian3.distance(h.position, to) } }); }
 const away = await s.pick(new Cesium.Ray(s.place(s.parts[0], 0, 0, 1e6), Cesium.Cartesian3.normalize(s.place(s.parts[0], 0, 0, 1e6), new Cesium.Cartesian3()))); return { out, away }; }"""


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
            r = await page.evaluate(CLASS, 'a.srp')
            want = {f'{i}/{c}': int(k) for i, (rec, at, low) in enumerate(((recs[0], 15, 31), (recs[1], 16, 255))) for c, k in zip(*np.unique(rec[:, at] & low, return_counts=True))}
            check('the class alone, step by step', r['points'] == 100000 and not r['wrong'] and not r['lit'] and r['hist'] == want, {k: r[k] for k in ('points', 'wrong', 'lit')})
            want = {f'{i}/{c}': int(k) for i, rec in enumerate(recs) for c, k in zip(*np.unique(rec[:, 12:14].copy().view('<u2'), return_counts=True))}
            check('whole nodes carry the intensity', r['light'] == want, len(want))
            r = await page.evaluate(CLASS, 'grey.srp')
            want = {f'0/{c}': int(k) for c, k in zip(*np.unique(grey[:, 12:14].copy().view('<u2'), return_counts=True))}
            check('whole nodes carry an intensity that is only in the colour', r['light'] == want and not r['wrong'] and not r['lit'], len(want))
            r = await page.evaluate(SHOW, [{'layers': ['new']}, .0001])
            check('one layer alone', r['done'] and not r['bad'] and r['shown'] == 30000, r)
            r = await page.evaluate(SHOW, [{'attributes': 'class'}, .0001])
            check('with the class: Cesium shows all points', r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000, r)
            r = await page.evaluate(SHOW, [{}, 20])
            check('far away: only a part is loaded', r['done'] and not r['bad'] and 0 < r['shown'] < r['total'], r)
            r = await page.evaluate(SHOW, [{}, .0001])
            check('close: Cesium shows all points of both surveys', r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000, r)
            r = await page.evaluate(PICK)
            for q in r['out']:
                rec, g = recs[q['part']], q['got']
                ok = False
                if g and g['raw'] == q['want'] and g['part'] == q['part'] and g['off'] < 1e-6:
                    for b in rec[(rec[:, :12].copy().view('<i4').reshape(-1, 3) == g['raw']).all(1)]:
                        v7 = q['part'] == 1
                        ok |= g['a'] == {'intensity': struct.unpack_from('<H', b, 12)[0], 'class': int(b[16]) if v7 else int(b[15]) & 31, 'source': struct.unpack_from('<H', b, 20 if v7 else 18)[0], 'user': int(b[17])}
                check('click', ok, q)
            check('click beside the points', r['away'] is None)
            page = await view(ranged=False)
            r = await page.evaluate("open_().then(() => 'opened', x => x.message)")
            check('a server without byte ranges is reported', 'byte ranges' in r, r)
            page = await view(kind=Odd)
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
            r = await page.evaluate("""async () => { const io = new s.io.constructor(s.url, .5), other = new s.io.constructor(s.url + '?other', 0) /* the browser queues requests for one address */, t = performance.now(); let on = true; const x = io.raw(0, 9).then(() => { on = false; return performance.now() - t; });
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
