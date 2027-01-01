"""Writes down which byte ranges a visitor of the comparison page reads from demo-srp.bin, for bench/server.mjs (#172): the opening and the fixed
views of the measurement (viewer/compare.html?measure=srp), in the order in which CesiumJS asks for them. A view for which nothing more has to be read is left
out at the end. `sent`: the requests as srp-cesium.mjs sends them; the first `alone` of them went out before the first tile: the header, then, as soon as
its first bytes were here, the others together (#188).
`wanted`: the pieces they were joined from, to measure what the joining is worth. Drawn on the CPU. Which pieces are joined depends a little on how
fast this PC is: copy the file to compare two of them.

usage: python bench/ranges.py out.json
"""
import asyncio, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'test'))
from playwright.async_api import async_playwright
from browser import PUBLIC, launch, serve

COUNT = """window.__view = 0; window.__sent = []; window.__wanted = []; const real = fetch; window.fetch = (u, o) => { const m = /bytes=(\\d+)-(\\d+)/.exec(o?.headers?.Range || ''); if (m) __sent.push([__view, +m[1], +m[2] + 1]); return real(u, o); };"""
# (file, text, the same with a note of what happens there)
EDITS = {'compare.html': ('put, t0: T0', 'put: v => { window.__view++; put(v); }, t0: T0'), 'srp-cesium.mjs': ('return new Promise((ok, no) => { if (!this.q.length)', 'window.__wanted?.push([window.__view, a, b]); return new Promise((ok, no) => { if (!this.q.length)')}


async def main(out):
    demo = os.path.join(PUBLIC, 'demo-srp.bin')
    if not os.path.isfile(demo):
        sys.exit('viewer/demo-srp.bin is missing, see bench/README.md')
    if not os.path.isfile(os.path.join(PUBLIC, 'cesium', 'vendor', 'cesium', 'Cesium.js')):
        sys.exit('viewer/cesium/vendor/ is missing: run npm run build:cesium first')
    async with async_playwright() as p:
        browser = await launch(p)
        page = await browser.new_page(viewport={'width': 900, 'height': 700})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.add_init_script(COUNT)

        def edit(name, old, new):
            async def f(route):
                r = await route.fetch()
                text = await r.text()
                if text.count(old) != 1:
                    errors.append(f'{name}: the place to count at is not there any more, see EDITS')
                await route.fulfill(response=r, body=text.replace(old, new))
            return f

        for name, (old, new) in EDITS.items():
            await page.route(f'**/{name}*', edit(name, old, new))
        await page.goto(serve(PUBLIC) + 'compare.html?measure=srp', timeout=120000)
        for _ in range(300):
            if errors:
                sys.exit(errors[0])
            if await page.evaluate('!!window.__result'):
                break
            await asyncio.sleep(1)
        else:
            sys.exit('the page did not finish in 300 s')
        result, sent, wanted = await page.evaluate('[__result, __sent, __wanted]')
        if result.get('error') or result.get('failed') or result.get('timeouts'):
            sys.exit(f'the page did not load every view: {json.dumps({k: result.get(k) for k in ("error", "failed", "timeouts")})}')
        await browser.close()
    # everything before the first view (the opening) belongs to it. `alone` counts what was read while opening
    steps = [{'sent': [r[1:] for r in sent if max(1, r[0]) == v], 'wanted': [r[1:] for r in wanted if max(1, r[0]) == v]} for v in range(1, max(r[0] for r in sent) + 1)]
    got = {tuple(r) for s in steps for r in s['wanted']}
    head = [r for r in steps[0]['sent'] if not any(r[0] <= a and b <= r[1] for a, b in got)]
    steps[0]['wanted'] = head + steps[0]['wanted']
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    text = json.dumps({'size': os.path.getsize(demo), 'alone': sum(r[0] == 0 for r in sent), 'steps': steps})
    with open(out + '.part', 'w', encoding='utf-8') as f:
        f.write(text)
    os.replace(out + '.part', out)
    print(', '.join(f'{len(s["sent"])}/{len(s["wanted"])}' for s in steps), 'requests/pieces per view;', f'{sum(b - a for s in steps for a, b in s["sent"]) / 1e6:.2f} MB')


asyncio.run(main(sys.argv[1]))
