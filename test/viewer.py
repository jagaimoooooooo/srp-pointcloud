"""The demo in a real browser: all three formats load completely, a click shows the attributes,
and a file whose index is split into pages shows as many points as the same file in one page. usage: python3 test/viewer.py"""
import asyncio, os, shutil, subprocess, sys, tempfile, time
from playwright.async_api import async_playwright
from browser import PUBLIC, open_demo, serve

TOOLS = os.path.join(PUBLIC, '..', 'lib', 'node')
HOME = 'shizuoka-center.srp'


async def split_index(p, errors):
    """the demo points again, once with the index in one page and once in many: returns the points shown for both"""
    shown = []
    with tempfile.TemporaryDirectory(prefix='srp-view-') as T:
        tool = lambda name, *a: subprocess.run(['node', '--max-old-space-size=6000', os.path.join(TOOLS, name + '.mjs'), *a], check=True, capture_output=True)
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


async def colours(p, errors):
    """SRP alone, coloured by class: every point on the screen gets its class, and photo colours read nothing more"""
    browser, page = await open_demo(p, serve() + '?srp=demo-srp.bin', 1280, 800, errors)
    await page.evaluate("fly(false);cam.dist=300;cam.pitch=.9;cam.yaw=-.8;cam.x=cam.y=0")
    await page.wait_for_function("eng.srp.want>0&&eng.srp.shown>=eng.srp.want&&!eng.srp.jobs.size&&!eng.srp.near.some(s=>!s.fine)", timeout=40000)
    before = await page.evaluate("eng.srp.bytes")
    # the first try to read the classes, and the first to read their model, fails: the page says so below the points, not over them, and tries again
    with open(os.path.join(PUBLIC, 'demo-srp.bin'), 'rb') as f:
        head = f.read(256)
    style, model, failed = int.from_bytes(head[128:136], 'little'), int.from_bytes(head[200:208], 'little'), []
    until = [0]

    async def broken(route):
        start = int((route.request.headers.get('range') or 'bytes=0-').split('=')[1].split('-')[0])
        kind = 'model' if start == model else 'node' if start > style else None  # and the first request for the classes of some nodes
        if kind and (kind not in failed or kind == 'model' and time.monotonic() < until[0]):  # the model stays out of reach for a second: one request in that time, not one for each node
            if kind == 'model' and kind not in failed:
                until[0] = time.monotonic() + 1
            failed.append(kind)
            return await route.abort()
        await route.continue_()
    await page.route('**/demo-srp.bin', broken)
    await page.select_option('#color', 'class')
    try:
        await page.wait_for_function("document.getElementById('legend').innerText.includes('分類を読めなかった')", timeout=20000)
        said = await page.evaluate("document.getElementById('load').hidden")
    except Exception:
        said = False
    try:
        await page.wait_for_function("(l=>l.length&&l.every(s=>s.clsN>=s.drawn))([...eng.srp.state.values()].filter(s=>s.stamp===eng.srp.stamp&&s.drawn))", timeout=40000)
        await page.wait_for_function("!document.getElementById('legend').innerText.includes('分類を読めなかった')", timeout=5000)  # the panel is brought up to date about 5 times a second
    except Exception:
        pass
    # 255 in the buffer of a node: class not known yet
    r = await page.evaluate("""() => { const g = document.getElementById('cv').getContext('webgl2'); let points = 0, unknown = 0; for (const s of eng.srp.state.values()) { if (s.stamp !== eng.srp.stamp || !s.drawn || !s.buf[3]) continue; const o = new Uint8Array(s.clsN); g.bindBuffer(g.COPY_READ_BUFFER, s.buf[3]); g.getBufferSubData(g.COPY_READ_BUFFER, 0, o); points += o.length; unknown += o.filter(c => c === 255).length; } return { points, unknown, shown: eng.srp.shown }; }""")
    r['regions'] = await page.evaluate("[...eng.srp.state.values()].filter(s=>s.stamp===eng.srp.stamp&&s.drawn).reduce((a,s)=>a+s.nd.styleLen,0)")
    r |= {'failed once': sorted(failed) == ['model', 'node'] and said, 'legend': await page.inner_text('#legend'), 'bytes': await page.evaluate("eng.srp.bytes") - before}
    now = await page.evaluate("eng.srp.bytes")
    await page.select_option('#color', 'rgb')
    await page.wait_for_timeout(1000)
    r['back'] = await page.evaluate("eng.srp.bytes") - now
    await browser.close()
    return r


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
        if os.path.isfile(os.path.join(PUBLIC, HOME)):  # the page without a query: the Shizuoka sample alone
            browser, page = await open_demo(p, serve(), 1280, 800, errors)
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
        paint = await colours(p, errors)
        print('colours by class', paint, sep='\n  ')
        if not (paint['points'] == paint['shown'] > 0 and paint['unknown'] == 0 and paint['failed once'] and paint['legend'] == '2 地表\n6 建物' and paint['regions'] <= paint['bytes'] < 1.15 * paint['regions'] and paint['back'] == 0):
            bad.append('colours by class')
        views = await exact(p, errors)
        print('exact low bits', *views, sep='\n  ')
        if not all(v['complete'] and v['have'] == v['need'] > 0 for v in views):
            bad.append('exact low bits')
        one, many = await split_index(p, errors)
        print('index in one page', one, 'in many', many, sep='\n  ')
        if not (one['pages'] == 0 < many['pages'] and one['shown'] == one['want'] == many['shown'] == many['want'] > 0):
            bad.append('split index')
    print('errors:', errors or 'none', '| not complete:', bad or 'none')
    return 1 if errors or bad else 0


sys.exit(asyncio.run(main()))
