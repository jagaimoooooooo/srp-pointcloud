"""lib/cesium in a real browser with the CesiumJS of node_modules: a file with a split index and an appended survey is shown
completely, every point is in its place, and a click gives the record of the source file. usage: python3 test/cesium.py"""
import asyncio, os, shutil, struct, subprocess, sys, tempfile
import numpy as np
from playwright.async_api import async_playwright
from browser import WINDOWS_CHROME, serve
from las import NATIVE as PROG, make

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
HTML = """<!doctype html><div id="map" style="width:640px;height:400px"></div><script>window.CESIUM_BASE_URL='cesium/'</script><script src="cesium/Cesium.js"></script>
<script type="module">import * as M from './lib/cesium/srp-cesium.mjs'; import * as SRP from './lib/core/format.mjs'; Object.assign(window, { M, SRP });
window.viewer = new Cesium.Viewer('map', { baseLayer: false, baseLayerPicker: false, geocoder: false, timeline: false, animation: false, infoBox: false, selectionIndicator: false }); viewer.useDefaultRenderLoop = false;
window.open_ = (o = {}) => M.SrpSource.open('a.srp', { Cesium, project: M.japanPlane(8), geoid: 42, exact: true, ...o }); /* places are checked with the exact bits, off by default since #104 */ window.ready = true;</script>"""

# makes every tile and compares it with the decoder of lib/core: whole numbers must be equal, places within 1 mm of the exact projection
PLACES = """async opt => { const s = await open_(opt), wasm = await (await fetch('lib/core/codec.wasm')).arrayBuffer(), file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), out = { points: 0, wrong: 0, worst: 0, pages: 0, curved: 0, coarse: 0 };
 for (const [p, H] of s.parts.entries()) { const K = await SRP.createCodec(wasm); K.setModel(H.model); for (let i = 0; i < H.known.length; i++) { const nd = H.known[i]; if (nd.page) { await s.page(p, nd); out.pages++; }
  const r = K.decode(nd.seg.map((o, q) => file.subarray(o, o + nd.segLen[q])), nd.count, nd), low = SRP.decodeFine(file.subarray(nd.fine, nd.fine + nd.fineLen), nd.n, nd.lb, nd.grid, r.pos), k = 2 ** nd.lb; let j = 0;
  for (const part of opt.attributes === true ? ['all'] : nd.seg.keys()) { const g = await s.tile(p, nd, String(part)), dv = new DataView(g), l = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(g, 20, l))), a = J.accessors[0], f = a.componentType === 5126, w = f ? 3 : 4, P = f ? new Float32Array(g, 28 + l, 3 * a.count) : new Uint16Array(g, 28 + l, 4 * a.count), M = J.nodes[0].matrix; if (nd.A.Q) out.curved++; if (nd.grid) out.coarse++;
   for (let q = 0; q < a.count; q++, j++) { out.points++; const v = [0, 1, 2].map(c => (r.pos[j] >>> 10 * c & 1023) * k + low[3 * j + c]), x = [P[w * q], P[w * q + 1], P[w * q + 2]]; if (!nd.A.Q && x.some((y, c) => y !== v[c])) out.wrong++; if (q % 37 === 0) { const G = [0, 1, 2].map(e => M[e] * x[0] + M[4 + e] * x[1] + M[8 + e] * x[2] + M[12 + e]), T = s.local(H, ...nd.A.o.map((y, c) => y + v[c])); out.worst = Math.max(out.worst, Math.hypot(G[0] - T[0], -G[2] - T[1], G[1] - T[2])); } } } if (j !== nd.n) out.wrong++; } } s.destroy(); return out; }"""

# lets Cesium choose and load the tiles. sse close to 0: everything
SHOW = """async ([opt, sse]) => { const s = await open_(opt), t = await s.tileset({ maximumScreenSpaceError: sse, cacheBytes: 2e9 }), bad = []; t.tileFailed.addEventListener(e => bad.push(e.message)); viewer.scene.primitives.removeAll(); viewer.scene.primitives.add(t); viewer.camera.flyToBoundingSphere(t.boundingSphere, { duration: 0, offset: new Cesium.HeadingPitchRange(0, -1.2, t.boundingSphere.radius * 3) });
 const end = performance.now() + 60000; let calm = 0; while (calm < 5 && performance.now() < end) { viewer.render(); await new Promise(r => setTimeout(r, 5)); calm = t.tilesLoaded && !s.busy ? calm + 1 : 0; } Object.assign(window, { s, t }); return { shown: t.statistics.numberOfPointsSelected, total: s.parts.reduce((n, H) => n + H.points, 0), layers: s.parts.flatMap(H => H.info.layers.map(l => l.name)), done: calm >= 5, bad }; }"""

# sharpen() on the view that SHOW left. at: what fails ('low', 'seg') while it works, sleepy: Cesium draws only on request. Counted: the pixels with a point on them, every frame
# (Cesium's own count of points drops while it swaps a tile), and the exact tiles that Cesium was given, against those of a source that is exact everywhere
SHARPEN = """async ([pixels, at, sleepy, turned]) => { const gl = viewer.scene.canvas.getContext('webgl2'), px = new Uint8Array(4 * gl.drawingBufferWidth * gl.drawingBufferHeight), S = viewer.scene, bad = []; let frames = 0; S.globe.show = S.skyBox.show = S.sun.show = S.moon.show = S.skyAtmosphere.show = false; t.tileFailed.addEventListener(e => bad.push(e.message));
 const lit = () => { viewer.render(); gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 0; i < px.length; i += 4) n += px[i] + px[i + 1] + px[i + 2] > 60; return n; }; lit(); t.show = false; const empty = lit(); t.show = true; const total = lit();
 if (turned) { t.modelMatrix = Cesium.Matrix4.fromTranslation(Cesium.Cartesian3.multiplyByScalar(viewer.camera.directionWC, turned, new Cesium.Cartesian3())); for (let i = 0; i < 20; i++) { viewer.render(); await new Promise(r => setTimeout(r, 5)); } }
 const own = s[at]; if (at) s[at] = () => Promise.reject(new Error('lost')); const given = [], make = s.tile; s.tile = async (...a) => { const g = await make.apply(s, a); if (a[4]) given.push([a, g.slice(0)]); return g; }; let tried = 0; const T = s.tile; s.tile = (...a) => { tried++; return T(...a); };
 const stop = s.sharpen(t, S, { pixels }), seen = new Set(), off = t.tileVisible.addEventListener(q => seen.add(q)), end = performance.now() + 30000; let least = Infinity, calm = 0, asked = true; S.requestRender = () => { asked = true; };
 while (calm < 8 && performance.now() < end) { if (!sleepy || asked) { asked = false; least = Math.min(least, lit()); frames++; } await new Promise(r => setTimeout(r, 5)); calm = t.tilesLoaded && !s.sharpening && !(sleepy && asked) ? calm + 1 : 0; } delete S.requestRender; const last = lit(); stop(); off(); s.tile = make; if (at) s[at] = own;
 const e = await open_({ attributes: s.attributes }), same = (a, b) => { const x = new Uint8Array(a), y = new Uint8Array(b); return x.length === y.length && x.every((v, i) => v === y[i]); }; let equal = 0; for (const [[p, nd, part], g] of given) if (same(g, await e.tile(p, nd, part))) equal++; e.destroy();
 return { done: calm >= 8, bad, empty, total, least, last, tried, made: given.length, equal, swapped: [...seen].filter(q => s.sharp.has(q) && !q.expireDate).length, left: s.fresh.size, frames, visible: seen.size }; }"""

# a tile that waits for its swap leaves the memory of Cesium before Cesium asks for it (the camera moves too fast), and comes back: drawing must go on. Then: stop, unload, start again
AWAY = """async () => { const S = viewer.scene, C = viewer.camera, errors = [], home = { destination: C.positionWC.clone(), orientation: { direction: C.directionWC.clone(), up: C.upWC.clone() } }, nap = () => new Promise(r => setTimeout(r, 5)), off = S.renderError.addEventListener((_, e) => errors.push(String(e))); const calm = async () => { const end = performance.now() + 30000; for (let n = 0; n < 8 && performance.now() < end;) { viewer.render(); await nap(); n = t.tilesLoaded && !s.sharpening && !s.fresh.size ? n + 1 : 0; } };
 const count = () => { const q = new Set(), f = t.tileVisible.addEventListener(x => q.add(x)); viewer.render(); f(); return [q.size, [...q].filter(x => s.sharp.has(x) && !x.expireDate).length]; }, leave = async () => { C.lookRight(Math.PI); for (let i = 0; i < 3; i++) { viewer.render(); await nap(); } t.trimLoadedTiles(); for (let i = 0; i < 3; i++) { viewer.render(); await nap(); } const left = t.statistics.numberOfTilesWithContentReady; C.setView(home); return left; };
 let stop = s.sharpen(t, S, { pixels: 0 }); const end = performance.now() + 30000; while (!s.fresh.size && performance.now() < end) { viewer.render(); await nap(); } const waiting = s.fresh.size; t.cullRequestsWhileMovingMultiplier = 1e12; for (let i = 0; i < 3; i++) { C.moveRight(.01); viewer.render(); await nap(); } const held = s.fresh.size, left = await leave(), fresh = s.fresh.size; t.cullRequestsWhileMovingMultiplier = 60; await calm(); const back = count();
 stop(); await leave(); await calm(); const rough = count(); stop = s.sharpen(t, S, { pixels: 0 }); await calm(); const again = count(); s.destroy(); off(); return { errors, waiting, held, left, fresh, back, rough, again, stopped: s.stops.size === 0 }; }"""

# the class alone (#4): the tiles are steps without intensity, their classes are those of the whole-node tiles, which have the intensity as well
CLASS = """async () => { const o = { Cesium, project: M.japanPlane(8) }, open = attributes => M.SrpSource.open('a.srp', { ...o, attributes }), whole = await open(true), alone = await open('class'), hist = {}, light = {}; let points = 0, wrong = 0, lit = 0;
  const values = g => { const l = new DataView(g).getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(g, 20, l))), v = J.bufferViews[2], n = J.accessors[2].count; return new Uint16Array(g, 28 + l + v.byteOffset, 2 * n); };
  const all = async (s, p, nd, part) => values(await s.tile(p, nd, part)), load = async (p, a, b) => { if (a.page) { await whole.page(p, a); await alone.page(p, b); }
    if (a.seg.length) { const w = await all(whole, p, a, 'all'); let i = 0; for (const k of b.seg.keys()) { const c = await all(alone, p, b, String(k)); for (let j = 0; j < c.length; j += 2, i += 2) { wrong += c[j] !== w[i]; lit += c[j + 1]; const h = p + '/' + c[j]; hist[h] = (hist[h] || 0) + 1; const q = p + '/' + w[i + 1]; light[q] = (light[q] || 0) + 1; } } wrong += i !== w.length; points += i / 2; }
    for (const [i, q] of a.kids.entries()) await load(p, q, b.kids[i]); };
  for (const [p, H] of whole.parts.entries()) for (const [i, t] of H.trees.entries()) await load(p, t[0], alone.parts[p].trees[i][0]);
  whole.destroy(); alone.destroy(); return { points, wrong, lit, hist, light }; }"""

PICK = """async () => { const out = []; for (const [p, H] of s.parts.entries()) for (const nd of H.known.filter(q => q.used).slice(0, 3)) { const wasm = await (await fetch('lib/core/codec.wasm')).arrayBuffer(), K = await SRP.createCodec(wasm); K.setModel(H.model); const file = new Uint8Array(await (await fetch('a.srp')).arrayBuffer()), r = K.decode(nd.seg.map((o, q) => file.subarray(o, o + nd.segLen[q])), nd.count, nd), low = SRP.decodeFine(file.subarray(nd.fine, nd.fine + nd.fineLen), nd.n, nd.lb, nd.grid, r.pos), j = nd.count[0] >> 1, raw = [0, 1, 2].map(c => SRP.nodeOrigin(H, nd, c) + (r.pos[j] >>> 10 * c & 1023) * 2 ** nd.lb + low[3 * j + c]), to = s.place(H, ...raw), up = Cesium.Cartesian3.normalize(to, new Cesium.Cartesian3()), from = Cesium.Cartesian3.add(to, Cesium.Cartesian3.multiplyByScalar(up, 100, new Cesium.Cartesian3()), new Cesium.Cartesian3()), ray = new Cesium.Ray(from, Cesium.Cartesian3.negate(up, up)), h = await s.pick(ray, { angle: 1e-6 }); out.push({ want: raw, part: p, got: h && { raw: h.raw, part: h.part, a: { intensity: h.attributes.intensity, class: h.attributes.class, source: h.attributes.source, user: h.attributes.user }, off: Cesium.Cartesian3.distance(h.position, to) } }); }
 const away = await s.pick(new Cesium.Ray(s.place(s.parts[0], 0, 0, 1e6), Cesium.Cartesian3.normalize(s.place(s.parts[0], 0, 0, 1e6), new Cesium.Cartesian3()))); return { out, away }; }"""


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
        shutil.copytree(os.path.join(ROOT, 'lib'), p('lib'))
        shutil.copytree(os.path.join(ROOT, 'node_modules', 'cesium', 'Build', 'Cesium'), p('cesium'))
        with open(p('index.html'), 'w', encoding='utf-8') as f:
            f.write(HTML)
        async with async_playwright() as pw:
            path = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
            browser = await pw.chromium.launch(executable_path=path, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
            errors = []

            async def view(ranged=True):
                page = await browser.new_page(viewport={'width': 640, 'height': 400})
                page.on('pageerror', lambda e: errors.append(str(e)))
                await page.goto(serve(T, ranged))
                await page.wait_for_function('window.ready', timeout=60000)
                return page

            page = await view()
            for name, opt in (('steps', {}), ('whole nodes with attributes', {'attributes': True}), ('steps with the class', {'attributes': 'class'})):
                r = await page.evaluate(PLACES, opt)
                check(f'{name}: every point in its place', r['points'] == 100000 and not r['wrong'] and r['worst'] < .001 and r['pages'] > 0 and r['coarse'] > 0, r)
            r = await page.evaluate(CLASS)
            want = {f'{i}/{c}': int(k) for i, (rec, at, low) in enumerate(((recs[0], 15, 31), (recs[1], 16, 255))) for c, k in zip(*np.unique(rec[:, at] & low, return_counts=True))}
            check('the class alone, step by step', r['points'] == 100000 and not r['wrong'] and not r['lit'] and r['hist'] == want, {k: r[k] for k in ('points', 'wrong', 'lit')})
            want = {f'{i}/{c}': int(k) for i, rec in enumerate(recs) for c, k in zip(*np.unique(rec[:, 12:14].copy().view('<u2'), return_counts=True))}
            check('whole nodes carry the intensity', r['light'] == want, len(want))
            r = await page.evaluate(SHOW, [{'layers': ['new']}, .0001])
            check('one layer alone', r['done'] and not r['bad'] and r['shown'] == 30000, r)
            r = await page.evaluate(SHOW, [{'attributes': 'class'}, .0001])
            check('with the class: Cesium shows all points', r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000, r)
            r = await page.evaluate(SHOW, [{}, 20])
            check('far away: only a part is loaded', r['done'] and not r['bad'] and 0 < r['shown'] < r['total'], r)
            r = await page.evaluate(SHOW, [{}, .0001])
            check('close: Cesium shows all points of both surveys', r['done'] and not r['bad'] and r['shown'] == r['total'] == 100000, r)
            for name, opt in (('sharpen', {'exact': False}), ('sharpen, whole nodes', {'exact': False, 'attributes': True}), ('sharpen, the class', {'exact': False, 'attributes': 'class'})):
                still = lambda r: r['done'] and not r['bad'] and r['empty'] < 100 and r['least'] > .9 * r['total'] > 1000 and not r['left']
                await page.evaluate(SHOW, [opt, .0001])
                r = await page.evaluate(SHARPEN, [1e9, None, False, 0])
                check(f'{name}: nothing is read again while the places are good enough', still(r) and not r['tried'], r)
                for what in ('low', 'seg'):  # lost: the exact bits, or the rough part that has to be read once more
                    r = await page.evaluate(SHARPEN, [0, what, False, 0])
                    check(f'{name}: the points stay when a part cannot be read ({what})', still(r) and r['tried'] and not r['made'] and not r['swapped'], r)
                r = await page.evaluate(SHARPEN, [0, None, True, 0])
                check(f'{name}: tiles are exact after a failure too, drawn only on request, and their points stay', still(r) and r['made'] == r['equal'] == r['swapped'] > 0, r)
            await page.evaluate(SHOW, [{'exact': False}, .0001])
            r = await page.evaluate(AWAY)
            check('sharpen: tiles that leave the memory while they wait come back exact', not r['errors'] and r['held'] >= r['waiting'] > 0 and r['left'] == r['fresh'] == 0 and r['back'][1] == r['again'][1] > 0 and r['rough'][1] == 0 and r['stopped'], r)
            # the same threshold, before and after the tileset is moved away from the camera by its modelMatrix
            n = []
            for far in (0, 1e6):
                await page.evaluate(SHOW, [{'exact': False}, .0001])
                r = await page.evaluate(SHARPEN, [.001, None, False, far])
                n.append((r['visible'], r['made']))
            check('sharpen: the distance follows the modelMatrix', n[0][1] > 0 and n[1][0] > 0 and n[1][1] == 0, n)
            await page.evaluate(SHOW, [{}, .0001])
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
            check('no errors in the page', not errors, errors)
            await browser.close()
    print('failed:', failed or 'none')
    return 1 if failed else 0


sys.exit(asyncio.run(main()))
