"""The demo in a real browser: all three formats load completely, a click shows the attributes,
and a file whose index is split into pages shows as many points as the same file in one page. usage: python3 test/viewer.py"""
import asyncio, os, shutil, subprocess, sys, tempfile
from playwright.async_api import async_playwright
from browser import PUBLIC, WINDOWS_CHROME, open_demo, serve
from las import NATIVE as PROG

HOME = 'shizuoka-center.srp'


async def split_index(p, errors):
    """the demo points again, once with the index in one page and once in many: returns the points shown for both"""
    shown = []
    with tempfile.TemporaryDirectory(prefix='srp-view-') as T:
        tool = lambda name, *a: subprocess.run([PROG, *(() if name == 'convert' else (name,)), *a], check=True, capture_output=True)  # srp-convert
        site, las = os.path.join(T, 'site'), os.path.join(T, 'a.las')
        shutil.copytree(PUBLIC, site, ignore=shutil.ignore_patterns('demo-*.bin', 'tiles-*.bin', '*.srp'))
        tool('restore', os.path.join(PUBLIC, 'demo-srp.bin'), las)
        for page in (4096, 20):
            tool('convert', las, os.path.join(site, 'demo-srp.bin'), '--no-overlap', f'--page={page}')
            browser, view = await open_demo(p, serve(site) + '?compare', 1280, 800, errors)
            await view.select_option('#preset', 'light')
            await view.select_option('#copies', '1')
            await view.wait_for_timeout(600)
            await view.evaluate("fly(false);cam.dist=300;cam.pitch=.9;cam.yaw=-.8;cam.x=cam.y=0")
            await view.wait_for_timeout(6000)
            shown.append(await view.evaluate("({shown:eng.srp.shown,want:eng.srp.want,pages:eng.srp.pages.size})"))
            await browser.close()
    return shown


async def exact(p, errors):
    """exact low bits: a node that got them for its first steps gets them for the steps that follow, too"""
    browser, page = await open_demo(p, serve() + '?srp=demo-srp.bin', 1280, 900, errors)
    await page.select_option('#preset', 'heavy')
    r = []
    for cam in ('cam.dist=300;cam.pitch=.7;cam.yaw=-.8;cam.x=0;cam.y=0', 'cam.dist=60;cam.pitch=.5;cam.yaw=2;cam.x=-60;cam.y=-20', 'cam.dist=300;cam.pitch=.7;cam.yaw=-.8;cam.x=0;cam.y=0'):
        await page.evaluate('fly(false);' + cam)
        await page.wait_for_timeout(600)
        try:
            await page.wait_for_function("eng.srp.want>0&&eng.srp.exNeed>0&&eng.srp.shown>=eng.srp.want&&eng.srp.exHave>=eng.srp.exNeed", timeout=20000, polling=250)
        except Exception:
            pass
        r.append(await page.evaluate("({need:eng.srp.exNeed,have:eng.srp.exHave,complete:eng.srp.shown>=eng.srp.want})"))
    await browser.close()
    return r


async def entry(p, errors, width, height):
    """the entry (viewer/index.html, CesiumJS since #93): all three formats open and draw points at the start of the route"""
    path = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
    browser = await p.chromium.launch(executable_path=path, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    page = await browser.new_page(viewport={'width': width, 'height': height})
    page.on('pageerror', lambda e: errors.append(str(e)))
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
    await page.goto(serve().rsplit('/', 1)[0] + '/index.html')
    try:
        await page.wait_for_function("window.__cmp&&['copc','tiles','srp'].every(k=>{const t=__cmp.sets[k];return t&&t.tilesLoaded&&t.statistics.numberOfPointsSelected>0})", timeout=120000, polling=500)
    except Exception:
        pass
    r = await page.evaluate("(()=>{const failures=window.__entryTileFailures??[], probe='__entry_failure_probe__';window.__cmp?.sets.srp?.tileFailed.raiseEvent({message:probe});const failureMonitor=failures.some(e=>e.format==='srp'&&e.message===probe);if(failureMonitor)failures.splice(failures.findIndex(e=>e.format==='srp'&&e.message===probe),1);return{formats:Object.fromEntries(['copc','tiles','srp'].map(k=>{const t=window.__cmp?.sets[k];return[k,{points:t?.statistics.numberOfPointsSelected??0,loaded:!!t?.tilesLoaded,note:document.getElementById('c-'+k).textContent}]})),tileFailures:[...failures],failureMonitor}})()")
    await browser.close()
    return r


async def main():
    errors, bad = [], []
    async with async_playwright() as p:
        for ranged in (True, False):
            browser, page = await open_demo(p, serve(ranged=ranged) + '?compare', 1280, 800, errors)
            await page.select_option('#preset', 'light')
            await page.wait_for_timeout(600)
            await page.evaluate("fly(false);cam.dist=430;cam.pitch=.65;cam.yaw=-.8;cam.x=cam.y=0")
            await page.wait_for_timeout(3000)
            t0 = await page.evaluate('performance.now()')
            try:  # all of the Shizuoka tile (763万点) in view: COPC needs more than the old fixed 9 s
                await page.wait_for_function("Object.values(eng).every(e=>e.want>0&&e.shown>=e.want)", timeout=40000, polling=250)
            except Exception:
                pass
            secs = round((await page.evaluate('performance.now()') - t0) / 1e3 + 3, 1)
            state =await page.evaluate("Object.fromEntries(Object.keys(eng).map(k=>[k,{shown:eng[k].shown,want:eng[k].want,MB:+(eng[k].bytes/1e6).toFixed(2),requests:eng[k].reqs}]))")
            box = await page.evaluate("(()=>{const r=document.getElementById('v-srp').getBoundingClientRect();return[r.left+r.width*.5,r.top+r.height*.45]})()")
            await page.mouse.click(*box)
            t0 = await page.evaluate('performance.now()')
            try:  # without a GPU the main thread is busy drawing, and a click may take more than the old fixed 6 s
                await page.wait_for_function("document.getElementById('info').innerText.includes('GPS時刻 ')", timeout=30000, polling=250)
            except Exception:
                pass
            print(f"click answered after {(await page.evaluate('performance.now()') - t0) / 1e3:.1f} s")
            info = (await page.inner_text('#info')).replace('\n', ' ')
            print(('range requests' if ranged else 'simulated line') + f', complete after {secs} s', state, info, sep='\n  ')
            bad += [k for k, v in state.items() if not v['shown'] or v['shown'] < v['want']]
            if 'GPS' not in info:
                bad.append('click')
            await browser.close()
        if os.path.isfile(os.path.join(PUBLIC, HOME)):  # the Shizuoka sample alone (the page without a query has no demo since #93)
            browser, page = await open_demo(p, serve() + '?srp=' + HOME, 1280, 800, errors)
            await page.wait_for_timeout(600)
            await page.evaluate("fly(false);cam.dist=300;cam.pitch=.9;cam.yaw=-.8;cam.x=cam.y=0")
            await page.wait_for_timeout(9000)
            home = await page.evaluate("({keys:Object.keys(eng),shown:eng.srp.shown,want:eng.srp.want,credit:!document.getElementById('credit').hidden})")
            print('Shizuoka alone', home, sep='\n  ')
            if not (home['keys'] == ['srp'] and home['shown'] == home['want'] > 0 and home['credit']):
                bad.append('Shizuoka')
            await browser.close()
        else:
            print('Shizuoka alone: skipped,', HOME, 'is not in viewer/')
        views = await exact(p, errors)
        print('exact low bits', *views, sep='\n  ')
        if not all(v['complete'] and v['have'] == v['need'] > 0 for v in views):
            bad.append('exact low bits')
        one, many = await split_index(p, errors)
        print('index in one page', one, 'in many', many, sep='\n  ')
        if not (one['pages'] == 0 < many['pages'] and one['shown'] == one['want'] == many['shown'] == many['want'] > 0):
            bad.append('split index')
        if os.path.isfile(os.path.join(PUBLIC, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
            for width, height in ((1280, 800), (390, 844)):
                r = await entry(p, errors, width, height)
                print(f'entry (CesiumJS, {width}px)', r, sep='\n  ')
                bad += [f'entry {width}px ' + k for k, v in r['formats'].items() if not (v['points'] > 0 and v['loaded'])]
                if not r['failureMonitor']:
                    bad.append(f'entry {width}px tile failure monitor')
                if r['tileFailures']:
                    bad.append(f'entry {width}px tile failures: {r["tileFailures"]}')
        else:  # in CI (test.yml builds it) a missing CesiumJS is a failure, not a skip
            print('entry (CesiumJS): skipped, viewer/cesium/vendor/ is missing (npm run build:cesium)')
            if os.environ.get('CI'):
                bad.append('entry: no CesiumJS')
    print('errors:', errors or 'none', '| not complete:', bad or 'none')
    return 1 if errors or bad else 0


sys.exit(asyncio.run(main()))
