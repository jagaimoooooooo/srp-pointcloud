"""The converter in a real browser: a conversion that fails keeps the older output of the same name and leaves nothing else behind.

usage: python3 test/convert_web.py (first: npm run build:wasm)
"""
import asyncio, base64, hashlib, os, struct, subprocess, sys, tempfile
import numpy as np
from playwright.async_api import async_playwright
from browser import launch, serve
from las import NATIVE, make

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
GO = """async ([bytes, opts]) => {
  const { srpConvert } = await import('/lib/rust/wasm/convert-web.mjs'), root = await navigator.storage.getDirectory(), out = { files: {} };
  const sum = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].join();
  try { const r = await srpConvert([new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], 'a.las')], opts); out.sum = await sum(r.file); out.name = r.file.name; out.cores = r.cores; } catch (e) { out.error = `${e.name}: ${e.message}`; out.kept = e.kept; }
  for await (const [name, h] of root.entries()) out.files[name] = h.kind === 'file' ? await sum(await h.getFile()) : null;
  return out;
}"""


async def main():
    bad = []

    def check(name, ok, note=''):
        print('ok   ' if ok else 'FAIL ', name, '' if ok else note, flush=True)
        if not ok:
            bad.append(name)

    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, 'a.las')
        make(path, 7, 0, 1, 3000)
        with open(path, 'rb') as f:
            small = f.read()
        out = os.path.join(folder, 'out.srp')
        subprocess.run([NATIVE, path, out], check=True, capture_output=True)
        with open(out, 'rb') as f:
            native = ','.join(str(v) for v in hashlib.sha256(f.read()).digest())
    big = bytearray(small) + struct.pack('<H16sHQ32s', 0, b'test', 7, 8000000, b'') + np.random.default_rng(1).bytes(8000000)
    struct.pack_into('<QI', big, 235, len(big) - 8000060, 1)  # the output is much larger than each of the files in between
    small, big = (base64.b64encode(b).decode() for b in (small, big))
    async with async_playwright() as p:
        browser, base = await launch(p), serve(ROOT)
        context = await browser.new_context()
        page = await context.new_page()
        await page.goto(base + 'package.json')
        go = lambda data, **opts: page.evaluate(GO, [data, opts])
        cdp, origin = await page.context.new_cdp_session(page), base.rstrip('/')
        first = await go(small)
        check('a new output', first.get('name') == 'out.srp' and first['files'] == {'out.srp': first['sum']}, first)
        check('the same bytes as from srp-convert', first.get('sum') == native, first)
        check('more than one core is used', first.get('cores', 0) > 1 or os.cpu_count() == 1, first)
        one = await go(small, cores=1)
        check('one core gives the same, in place of the older one', one.get('sum') == first.get('sum') and one['files'] == first['files'], one)
        for room in (3000000, 6000000):  # no room for the output
            await cdp.send('Storage.overrideQuotaForOrigin', {'origin': origin, 'quotaSize': room})
            r = await go(big)
            check(f'room for {room} bytes: the older output stays, nothing else (#283)', 'error' in r and r['files'] == first['files'], r)
        r = await go(big, name='new.srp')
        check('no output yet: nothing is left', 'error' in r and r['files'] == first['files'], r)
        await cdp.send('Storage.overrideQuotaForOrigin', {'origin': origin})
        r = await go(big)
        check('with room the older output is replaced', r.get('sum') not in (None, first['sum']) and r['files'] == {'out.srp': r['sum']}, r)
        before = r['files']
        r = await go(small, name='a/b.srp')
        check('a name that cannot be used is refused', 'error' in r and r['files'] == before, r)
        r = await go(small, cores=0)
        check('0 cores are refused', 'error' in r and r['files'] == before, r)
        await page.evaluate("navigator.storage.getDirectory().then(async d => { const w = await (await d.getFileHandle('a.las', { create: true })).createWritable(); await w.write('LASF, a source'); await w.close(); })")
        r = await go(small, name='a.las')
        check('a LAS file of that name is not replaced', 'LAS or LAZ' in r.get('error', '') and len(r['files']) == 2, r)
        await page.evaluate("navigator.storage.getDirectory().then(async d => { await d.removeEntry('a.las'); window.busy = await (await d.getFileHandle('out.srp')).createWritable(); })")
        r = await go(small)
        again = await go(small)  # the next one takes the same other name
        check('the older output is open elsewhere: both stay', r.get('kept') == 'out.srp.new' and r['files'].get('out.srp') == before['out.srp'] and r['files'].get('out.srp.new') == first['sum'] and again['files'] == r['files'], r)
        await page.evaluate("busy.abort().then(() => navigator.storage.getDirectory()).then(d => d.removeEntry('out.srp.new').catch(() => {}))")
        # two at once, and a tab that is closed on the way (#287)
        two = await page.evaluate("""async bytes => { const { srpConvert } = await import('/lib/rust/wasm/convert-web.mjs'), f = new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], 'a.las');
          return Promise.all([{}, {}, { name: 'b.srp' }].map(o => srpConvert([f], o).then(r => r.file.arrayBuffer()).then(b => crypto.subtle.digest('SHA-256', b)).then(d => [...new Uint8Array(d)].join(), e => e.message))); }""", small)
        check('two conversions to one name: the second is refused, another name is not', two == [first['sum'], 'out.srp: another conversion is making it', first['sum']], two)
        await page.evaluate("navigator.storage.getDirectory().then(async d => { await d.removeEntry('b.srp'); await d.getDirectoryHandle('srp-mine', { create: true }); })")
        tab = await context.new_page()
        await tab.route('**/srp-convert.wasm', lambda route: None)  # never answered: this conversion does not end
        await tab.goto(base + 'package.json')
        await tab.evaluate('([bytes, go]) => { eval(go)([bytes, {}]); }', [small, GO])
        names = "navigator.storage.getDirectory().then(async d => { const k = []; for await (const n of d.keys()) if (n.startsWith('srp-')) k.push(n); return k; })"
        for _ in range(500):
            if len(await page.evaluate(names)) == 2:
                break
            await asyncio.sleep(.01)
        r = await go(small, name='b.srp')
        alive = await page.evaluate(names)
        await tab.close()
        left = await page.evaluate(names)
        check('the folder of a conversion that is still running stays', len(alive) == 2 and 'error' not in r, [alive, r])
        r = await go(small, name='b.srp')
        check('the folder of a closed tab is removed by the next conversion, other folders are not', len(left) == 2 and await page.evaluate(names) == ['srp-mine'], [left, r])
        await page.evaluate("navigator.storage.getDirectory().then(async d => { await d.removeEntry('b.srp'); await d.removeEntry('srp-mine'); })")
        await page.evaluate("delete FileSystemFileHandle.prototype.move")
        r = await go(small)
        check('a browser that cannot move files writes directly', r.get('sum') == first['sum'] and r['files'] == first['files'], r)
        await browser.close()
    sys.exit(f'{len(bad)} failed' if bad else 0)


if not os.path.isfile(os.path.join(ROOT, 'lib', 'rust', 'wasm', 'srp-convert.wasm')):
    sys.exit('lib/rust/wasm/srp-convert.wasm is missing: npm run build:wasm')
asyncio.run(main())
