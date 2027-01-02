"""The site in a real browser, 1280 and 390 pixels wide: the entry draws its points, the comparison opens all three formats, the explanation has its figures, and the
centre of Shizuoka is shown completely. No page may report an error. usage: python3 test/viewer.py (first: npm run build:cesium)"""
import asyncio, os, sys
from playwright.async_api import async_playwright
from browser import PUBLIC, launch, serve

HOME = 'shizuoka-center.srp'


async def entry(page, base):
    """viewer/index.html: the points at the top (a picture where the file of the centre is missing), the figure of the three steps, and old links"""
    await page.goto(base + 'index.html')
    bad, r, file = [], {}, os.path.isfile(os.path.join(PUBLIC, HOME))
    try:
        await page.wait_for_function("document.querySelector('#read:not([hidden])') || document.querySelector('.hero > img')?.naturalWidth", timeout=30000)
        r['top'] = await page.evaluate("document.querySelector('#read').innerText || 'picture'")
        if file != ('MB' in r['top']):
            bad.append('points at the top')
        seen = []
        for part, what in ((.12, '#logic-n'), (.5, '#logic-sum'), (.97, '#logic-read')):
            await page.evaluate("f => { const b = document.querySelector('#logic-tall').getBoundingClientRect(); scrollTo({ top: scrollY + b.top + (b.height - innerHeight) * f, behavior: 'instant' }); }", part)
            await page.wait_for_function("id => { const e = document.querySelector(id); return e.textContent && e.offsetParent; }", arg=what, timeout=30000)
            seen.append(await page.inner_text(what))
        r['figure'] = seen
    except Exception as e:
        bad.append(f'figure: {str(e)[:200]}')
    await page.evaluate("document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; })")
    await page.wait_for_function("[...document.images].every(i => i.complete)", timeout=20000)
    r.update(await page.evaluate("({ broken: [...document.images].filter(i => !i.naturalWidth).map(i => i.src), wide: document.documentElement.scrollWidth > innerWidth })"))
    bad += [k for k in ('broken', 'wide') if r[k]]
    for old, new in {'index.html?srp=' + HOME: 'cesium/', 'index.html#spec': 'webgl.html#spec', 'index.html#demo': 'compare.html', 'index.html?measure=none': 'compare.html?measure=none', 'webgl.html?compare': 'compare.html', 'webgl.html?srp=' + HOME: 'cesium/', 'webgl.html#results': '#traffic', 'webgl.html#use': '#use'}.items():
        await page.goto('about:blank')  # or a change of the hash alone would not load the page again
        await page.goto(base + old)
        try:
            await page.wait_for_url(base + new, timeout=10000)
        except Exception:
            bad.append(f'{old} leads to {page.url}')
    return r, bad


async def compare(page, base):
    """viewer/compare.html (CesiumJS): all three formats open and draw points at the start of the route, and once more after a change of the settings"""
    # Track each tileset before it is added to the scene and starts requesting tiles.
    await page.add_init_script("""(() => {
      const failures = [];
      window.__tileFailures = failures;
      Object.defineProperty(window, '__cmp', { configurable: true, set(cmp) {
        Object.defineProperty(window, '__cmp', { configurable: true, enumerable: true, writable: true, value: cmp });
        for (const k of ['copc', 'tiles', 'srp']) {
          let tileset = cmp.sets[k];
          const track = t => t?.tileFailed.addEventListener(e => failures.push({format: k, message: e.message}));
          track(tileset);
          Object.defineProperty(cmp.sets, k, { configurable: true, enumerable: true, get: () => tileset, set: t => { tileset = t; track(t); } });
        }
      } });
    })();""")
    await page.goto(base + 'compare.html')
    try:
        await page.wait_for_function("window.__cmp&&['copc','tiles','srp'].every(k=>{const t=__cmp.sets[k];return t&&t.tilesLoaded&&t.statistics.numberOfPointsSelected>0})", timeout=120000, polling=500)
    except Exception:
        pass
    r = await page.evaluate("(()=>{const failures=window.__tileFailures??[], probe='__failure_probe__';window.__cmp?.sets.srp?.tileFailed.raiseEvent({message:probe});const failureMonitor=failures.some(e=>e.format==='srp'&&e.message===probe);if(failureMonitor)failures.splice(failures.findIndex(e=>e.format==='srp'&&e.message===probe),1);return{formats:Object.fromEntries(['copc','tiles','srp'].map(k=>{const t=window.__cmp?.sets[k];return[k,{points:t?.statistics.numberOfPointsSelected??0,loaded:!!t?.tilesLoaded,note:['c-','s-','d-'].map(x=>document.getElementById(x+k).textContent).join(' ')}]})),tileFailures:[...failures],failureMonitor}})()")
    bad = [k for k, v in r['formats'].items() if not (v['points'] > 0 and v['loaded'])]
    if not r['failureMonitor']:
        bad.append('tile failure monitor')
    if r['tileFailures']:
        bad.append(f'tile failures: {r["tileFailures"]}')
    try:  # the settings: the last of the conditions, then one format alone
        await page.evaluate("document.querySelector('#pre button').click()")  # a tab that comes back while the formats load: the clocks start again
        await page.wait_for_function("parseFloat(document.getElementById('c-srp').textContent) > .5", timeout=30000, polling=100)
        if await page.evaluate("document.dispatchEvent(new Event('visibilitychange')), parseFloat(document.getElementById('c-srp').textContent) > .2"):
            bad.append('the time of a hidden tab counts')
        await page.evaluate("[...document.querySelectorAll('#pre button')].at(-1).click()")
        await page.wait_for_function("['copc','tiles','srp'].every(k=>/そろった|遅い|ほぼ同時/.test(document.getElementById('s-'+k).textContent))", timeout=90000, polling=500)
        r['again'] = await page.evaluate("['srp','tiles','copc'].map(k=>['c-','s-','d-'].map(x=>document.getElementById(x+k).textContent).join(' '))")
        await page.evaluate("document.querySelectorAll('#only button')[1].click()")
        await page.wait_for_function("document.getElementById('s-srp').textContent==='そろった' && document.querySelectorAll('.views figure:not([hidden])').length===1", timeout=60000, polling=500)
        if await page.evaluate("[1000, 300].map(v => { const t = document.getElementById('t'); t.value = v; t.dispatchEvent(new Event('input')); return document.getElementById('play').textContent; }).join()") != 'もう一度飛ぶ,飛ぶ':
            bad.append('the button after the slider')
        await page.click('#play')  # a click on a pane ends the flight, and the clock starts again
        await page.wait_for_timeout(500)
        await page.click('#v-srp', position={'x': 30, 'y': 300})
        await page.wait_for_function("document.getElementById('play').textContent==='飛ぶ' && document.getElementById('s-srp').textContent==='そろった'", timeout=60000, polling=250)
        await page.evaluate("__cmp.sets.srp.tileFailed.raiseEvent({message:'probe'})")  # in a later view than the one that opened the file
        await page.wait_for_function("document.getElementById('s-srp').textContent.includes('読めませんでした')", timeout=5000)
    except Exception as e:
        bad.append(f'settings: {str(e)[:200]}')
    if await page.evaluate("document.documentElement.scrollWidth > innerWidth"):
        bad.append('wider than the screen')
    return r, bad


async def explain(page, base):
    """webgl.html: pictures, file maps and the slider"""
    await page.goto(base + 'webgl.html')
    await page.evaluate("document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; })")
    await page.wait_for_function("[...document.images].every(i => i.complete)", timeout=20000)
    r = await page.evaluate("""(() => { const seen = []; for (const v of [0, 1, 2, 3, 4]) { const s = document.getElementById('step'); s.value = v; s.oninput(); seen.push(document.getElementById('s-b').textContent + ' ' + document.querySelectorAll('#s-map i').length); }
      return { broken: [...document.images].filter(i => !i.naturalWidth).map(i => i.src), seen, wide: document.documentElement.scrollWidth > innerWidth }; })()""")
    bad = [k for k, ok in {'pictures': not r['broken'], 'slider': len(set(r['seen'])) == 5, 'wider than the screen': not r['wide']}.items() if not ok]
    return r, bad


async def centre(page, base):
    """viewer/cesium/: 6,218万点 in one file, and a click that gives a record"""
    await page.add_init_script("window.failed = 0; { let t; Object.defineProperty(window, 'tileset', { configurable: true, get: () => t, set: v => { t = v; v.tileFailed.addEventListener(() => { window.failed++; }); } }); }")
    await page.goto(base + 'cesium/')
    r = {}
    try:
        await page.wait_for_function("window.tileset?.tilesLoaded && tileset.statistics.numberOfPointsSelected > 0", timeout=120000, polling=500)
        r['points'] = await page.evaluate('tileset.statistics.numberOfPointsSelected')
        box = await page.locator('#map').bounding_box()
        await page.mouse.click(box['x'] + box['width'] * .5, box['y'] + box['height'] * .6)
        await page.wait_for_function("document.getElementById('info').textContent.includes('GPS')", timeout=30000, polling=250)
        r['settings'] = not await page.is_visible('#more')
        if not r['settings']:  # on a phone the settings take the place of the points, which go on loading behind them
            await page.click('#more')
            await page.evaluate('void (window.before = tileset)')
            await page.select_option('#color', 'class')
            await page.wait_for_function("tileset !== before && tileset.tilesLoaded && tileset.statistics.numberOfPointsSelected > 0", timeout=60000, polling=250)
            await page.click('#more')
            r['settings'] = await page.is_visible('#map canvas') and not await page.is_visible('#color')
    except Exception as e:
        r['error'] = str(e)[:200]
    r['info'], r['failed'] = await page.inner_text('#info'), await page.evaluate('window.failed')
    return r, [w for w, wrong in {'points and a click': 'error' in r and 'settings' not in r, 'tiles failed': r['failed'] != 0, 'settings': r.get('settings') is False}.items() if wrong]


async def blind(page, base):
    """viewer/cesium/ in a browser without WebGL: it says so, and no decoder worker stays behind (#269)"""
    await page.add_init_script("{ const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...o) { return /webgl/.test(kind) ? null : real.call(this, kind, ...o); }; } { const Real = Worker; window.alive = new Set(); window.made = 0; window.Worker = class extends Real { constructor(...o) { super(...o); window.made++; window.alive.add(this); } terminate() { window.alive.delete(this); super.terminate(); } }; }")
    await page.goto(base + 'cesium/')
    r = {}
    try:
        await page.wait_for_function("document.getElementById('net').textContent.includes('WebGLが使えない') && !document.getElementById('info').textContent && made && !alive.size", timeout=60000, polling=250)
    except Exception as e:
        r['error'] = str(e)[:200]
    r.update(await page.evaluate("({ made, alive: alive.size, net: document.getElementById('net').textContent })"))
    return r, ['no WebGL'] if 'error' in r else []


async def main():
    if not os.path.isfile(os.path.join(PUBLIC, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
        sys.exit('viewer/cesium/vendor/ is missing: npm run build:cesium')
    errors, bad, base = [], [], serve()
    async with async_playwright() as p:
        for width, height in ((1280, 800), (390, 844)):
            for check in (entry, explain, compare, centre, blind):
                if check in (centre, blind) and not os.path.isfile(os.path.join(PUBLIC, HOME)):
                    print(f'{check.__name__}: skipped, {HOME} is not in viewer/')
                    continue
                browser = await launch(p)
                page = await browser.new_page(viewport={'width': width, 'height': height})
                page.on('pageerror', lambda e, check=check: check is blind and 'WebGL' in str(e) or errors.append(str(e)))
                r, wrong = await check(page, base)
                print(f'{check.__name__} ({width}px)', r, sep='\n  ')
                bad += [f'{check.__name__} {width}px: {w}' for w in wrong]
                await browser.close()
    print('errors:', errors or 'none', '| not complete:', bad or 'none')
    return 1 if errors or bad else 0


sys.exit(asyncio.run(main()))
