"""The file maps of viewer/webgl.html (the hero and #how): which bytes of viewer/demo-srp.bin CesiumJS asks for in each view,
from opening the file until the view is complete, and the pictures of the same views. Every view starts on a new page.
With --write it puts the numbers into viewer/webgl.html (const F, S, R and edge) and the pictures into viewer/img/ (hero.webp at 1440 x 900, d1 to d4 at
1152 x 720, encoded by the browser). Without a GPU: about two minutes. usage: python3 scripts/shots.py [--write] (first: npm run build:cesium)
"""
import asyncio, base64, json, os, re, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright
from browser import PUBLIC, launch, serve

# name, distance in m, heading and pitch in degrees, the point looked at (m east and north of the middle, m above the ground), maximumScreenSpaceError
VIEWS = (('d1', 2600, -40, -43, 0, 0, 20, 2.5), ('d2', 900, -40, -41, 0, 0, 20, 2.5), ('d3', 330, -40, -34, 0, -40, 20, 2.5), ('d4', 75, -40, -24, -30, -60, 10, 2.5), ('hero', 540, -40, -36, 0, -10, 30, .5))
PAGE = """<!DOCTYPE html><meta charset="utf-8"><link rel="stylesheet" href="cesium/vendor/cesium/Widgets/widgets.css"><style>html,body,#v{margin:0;height:100%;overflow:hidden}.cesium-viewer-bottom{display:none}</style><div id="v"></div>
<script>window.CESIUM_BASE_URL = 'cesium/vendor/cesium/';</script><script src="cesium/vendor/cesium/Cesium.js"></script><script type="module">
import { SrpSource, japanPlane } from './cesium/vendor/lib/cesium/srp-cesium.mjs';
const C = Cesium, project = japanPlane(8), off = Object.fromEntries(['baseLayer', 'baseLayerPicker', 'geocoder', 'homeButton', 'sceneModePicker', 'navigationHelpButton', 'timeline', 'animation', 'infoBox', 'selectionIndicator', 'fullscreenButton', 'globe', 'skyBox', 'skyAtmosphere'].map(k => [k, false]));
window.shot = async (d, heading, pitch, x, y, z, sse) => {
  const { scene, camera } = new C.Viewer('v', { ...off, environmentMapOptions: { enabled: false } }); scene.backgroundColor = C.Color.fromCssColorString('#08141e'); // the token deep (DESIGN.md)
  const srp = await SrpSource.open('demo-srp.bin', { Cesium, project, geoid: -19 }), at = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(...project([-10200, -114150]), 0));
  camera.lookAt(C.Matrix4.multiplyByPoint(at, new C.Cartesian3(x, y, z), new C.Cartesian3()), new C.HeadingPitchRange(C.Math.toRadians(heading), C.Math.toRadians(pitch), d));
  const tiles = scene.primitives.add(await srp.tileset({ maximumScreenSpaceError: sse })); let failed = 0; tiles.tileFailed.addEventListener(() => { failed++; });
  await new Promise((ok, no) => { let n = 0; setTimeout(() => no(new Error('the view is not complete after 100 s')), 1e5); scene.renderError.addEventListener((_, e) => no(e)); scene.postRender.addEventListener(() => { if (tiles.statistics.numberOfPointsSelected && tiles.tilesLoaded) { if (++n === 5) ok(); } else n = 0; }); });
  window.click = () => srp.pick(camera.getPickRay(new C.Cartesian2(innerWidth / 2, innerHeight / 2)));
  return { points: tiles.statistics.numberOfPointsSelected, failed, edge: ['fine', 'class', 'cold'].map(k => srp.parts[0].regions[k] ?? srp.parts[0].regions.style) }; };
</script>"""
WEBP = """async ([png, w, h]) => { const b = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob()), c = new OffscreenCanvas(w, h);
c.getContext('2d').drawImage(b, 0, 0, w, h); const r = new FileReader(), blob = await c.convertToBlob({ type: 'image/webp', quality: .82 }); return await new Promise(ok => { r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(blob); }); }"""


def join(asked):
    """the ranges in the order of the file, gaps under 30 KB closed: thinner than a line of the map"""
    out = []
    for a, b in sorted(asked):
        if out and a - out[-1][1] < 30000:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


async def main():
    size, S, R, edge, shots = os.path.getsize(os.path.join(PUBLIC, 'demo-srp.bin')), [], {}, None, {}
    async with async_playwright() as p:
        browser, base = await launch(p), serve()
        for name, *view in VIEWS:
            page, errors, asked = await browser.new_page(viewport={'width': 1440, 'height': 900}), [], []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('request', lambda r: 'demo-srp.bin' in r.url and asked.append((int((m := re.match(r'bytes=(\d+)-(\d+)', r.headers['range']))[1]), min(size, int(m[2]) + 1))))
            await page.route('**/shot.html', lambda r: r.fulfill(content_type='text/html', body=PAGE))
            await page.goto(base + 'shot.html')
            r = await page.evaluate('v => shot(...v)', view)
            png = base64.b64encode(await page.screenshot()).decode()
            if errors or r['failed']:
                sys.exit(f'{name}: {errors} {r}')
            read, edge, R[name] = sum(b - a for a, b in asked), r['edge'], join(asked)
            if name == 'hero':
                hero = r['points']
            else:
                S.append([view[0], read, r['points'], name])
            print(name, f"{len(asked)} requests, {read} bytes, {r['points']} points")
            if name == 'd4':
                n = len(asked)
                hit = await page.evaluate('click().then(h => new Promise(ok => setTimeout(() => ok(h && h.xyz), 2000)))')  # the low bits for the next click are read after the answer (#251)
                R['click'] = join(asked[n:])
                S.append(sum(b - a for a, b in asked[n:]))  # S[4]: the bytes of the click
                print('click', hit, S[4], 'bytes')
            shots[name] = base64.b64decode(await page.evaluate(WEBP, [png, *((1440, 900) if name == 'hero' else (1152, 720))]))
            await page.close()
        await browser.close()
    if '--write' in sys.argv:
        path, js = os.path.join(PUBLIC, 'webgl.html'), lambda v: json.dumps(v, separators=(',', ':'))
        with open(path, encoding='utf8') as f:
            s = f.read()
        s, n = re.subn(r'const F = \d+, S = .*?, R = \{.*?\}, \$ = i', lambda m: f'const F = {size}, S = {js(S)}, R = {js(R)}, $ = i', s)
        s, k = re.subn(r'edge = \[[^\]]*\]', f'edge = {js(edge)}', s)
        s, c = re.subn(r'(<span id="hero-n">)[^<]*', lambda m: f'{m[1]}{round(hero / 1e4)}万点', s)
        assert n == k == c == 1
        with open(path, 'w', encoding='utf8', newline='\n') as f:
            f.write(s)
        print('wrote', path)
    to = os.path.join(PUBLIC, 'img') if '--write' in sys.argv else tempfile.mkdtemp(prefix='srp-shots-')
    for name, data in shots.items():  # last: a run that fails changes nothing
        with open(os.path.join(to, name + '.webp'), 'wb') as f:
            f.write(data)
    print('pictures in', to)


asyncio.run(main())
