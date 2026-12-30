"""The site in a real browser, 1280 and 390 pixels wide: the comparison on the entry opens all three formats, the explanation has its figures, and the
centre of Shizuoka is shown completely. No page may report an error. usage: python3 test/viewer.py (first: npm run build:cesium)"""
import asyncio, os, sys
from playwright.async_api import async_playwright
from browser import PUBLIC, launch, serve

HOME = 'shizuoka-center.srp'


async def entry(page, base):
    """the entry (viewer/index.html, CesiumJS since #93): all three formats open and draw points at the start of the route"""
    # Track each tileset before it is added to the scene and starts requesting tiles.
    await page.add_init_script("""(() => {
      const failures = [];
      window.__entryTileFailures = failures;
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
    await page.goto(base + 'index.html')
    try:
        await page.wait_for_function("window.__cmp&&['copc','tiles','srp'].every(k=>{const t=__cmp.sets[k];return t&&t.tilesLoaded&&t.statistics.numberOfPointsSelected>0})", timeout=120000, polling=500)
    except Exception:
        pass
    r = await page.evaluate("(()=>{const failures=window.__entryTileFailures??[], probe='__entry_failure_probe__';window.__cmp?.sets.srp?.tileFailed.raiseEvent({message:probe});const failureMonitor=failures.some(e=>e.format==='srp'&&e.message===probe);if(failureMonitor)failures.splice(failures.findIndex(e=>e.format==='srp'&&e.message===probe),1);return{formats:Object.fromEntries(['copc','tiles','srp'].map(k=>{const t=window.__cmp?.sets[k];return[k,{points:t?.statistics.numberOfPointsSelected??0,loaded:!!t?.tilesLoaded,note:document.getElementById('c-'+k).textContent}]})),tileFailures:[...failures],failureMonitor}})()")
    bad = [k for k, v in r['formats'].items() if not (v['points'] > 0 and v['loaded'])]
    if not r['failureMonitor']:
        bad.append('tile failure monitor')
    if r['tileFailures']:
        bad.append(f'tile failures: {r["tileFailures"]}')
    return r, bad


async def explain(page, base):
    """webgl.html: pictures, file maps, the slider and the bars. Links to the WebGL viewer, gone since #102, lead to the pages that took its place"""
    await page.goto(base + 'webgl.html')
    await page.evaluate("document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; })")
    await page.wait_for_function("[...document.images].every(i => i.complete)", timeout=20000)
    r = await page.evaluate("""(() => { const seen = []; for (const v of [0, 1, 2, 3, 4]) { const s = document.getElementById('step'); s.value = v; s.oninput(); seen.push(document.getElementById('s-b').textContent + ' ' + document.querySelectorAll('#s-map i').length); }
      return { broken: [...document.images].filter(i => !i.naturalWidth).map(i => i.src), seen, bars: document.querySelectorAll('#bars .r').length, wide: document.documentElement.scrollWidth > innerWidth }; })()""")
    bad = [k for k, ok in {'pictures': not r['broken'], 'slider': len(set(r['seen'])) == 5, 'bars': r['bars'] == 12, 'wider than the screen': not r['wide']}.items() if not ok]
    for old, new in {'webgl.html?compare': '', 'webgl.html?srp=' + HOME: 'cesium/', 'index.html?srp=' + HOME: 'cesium/', 'index.html#spec': 'webgl.html#spec'}.items():
        await page.goto(base + old)
        try:
            await page.wait_for_url(base + new, timeout=10000)
        except Exception:
            bad.append(f'{old} leads to {page.url}')
    return r, bad


async def centre(page, base):
    """viewer/cesium/: 6,218万点 in one file, and a click that gives a record"""
    await page.add_init_script("window.failed = 0; { let t; Object.defineProperty(window, 'tileset', { configurable: true, get: () => t, set: v => { t = v; v.tileFailed.addEventListener(() => { window.failed++; }); } }); }")
    await page.goto(base + 'cesium/')
    r = {}
    try:
        await page.wait_for_function("window.tileset?.tilesLoaded && tileset.statistics.numberOfPointsSelected > 0", timeout=120000, polling=500)
        r['points'] = await page.evaluate('tileset.statistics.numberOfPointsSelected')
        await page.mouse.click(page.viewport_size['width'] * .5, page.viewport_size['height'] * .7)
        await page.wait_for_function("document.getElementById('info').textContent.includes('GPS')", timeout=30000, polling=250)
    except Exception as e:
        r['error'] = str(e)[:200]
    r['info'], r['failed'] = await page.inner_text('#info'), await page.evaluate('window.failed')
    return r, [w for w, wrong in {'points and a click': 'error' in r, 'tiles failed': r['failed'] != 0}.items() if wrong]


async def main():
    if not os.path.isfile(os.path.join(PUBLIC, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
        sys.exit('viewer/cesium/vendor/ is missing: npm run build:cesium')
    errors, bad, base = [], [], serve()
    async with async_playwright() as p:
        for width, height in ((1280, 800), (390, 844)):
            for check in (explain, entry, centre):
                if check is centre and not os.path.isfile(os.path.join(PUBLIC, HOME)):
                    print(f'centre: skipped, {HOME} is not in viewer/')
                    continue
                browser = await launch(p)
                page = await browser.new_page(viewport={'width': width, 'height': height})
                page.on('pageerror', lambda e: errors.append(str(e)))
                r, wrong = await check(page, base)
                print(f'{check.__name__} ({width}px)', r, sep='\n  ')
                bad += [f'{check.__name__} {width}px: {w}' for w in wrong]
                await browser.close()
    print('errors:', errors or 'none', '| not complete:', bad or 'none')
    return 1 if errors or bad else 0


sys.exit(asyncio.run(main()))
