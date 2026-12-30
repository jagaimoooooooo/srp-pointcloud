# Draws the five figures of the page from bench/.local/figures/*.json (made by scripts/figures.mjs) into viewer/img/*.webp.
#   .venv/Scripts/python scripts/figures.py   (Windows; bin/python elsewhere). Uses the local Chrome, like the tests (CHROME to point elsewhere)
# Each point is a filled circle in its colour, lower points first, on the page's dark background. Also writes a .png beside each json to look at.
import asyncio, base64, json, os, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / 'test'))
from browser import WINDOWS_CHROME  # noqa: E402
import shutil  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / 'bench' / '.local' / 'figures', ROOT / 'viewer' / 'img'
DRAW = '''({ w, px, rad, pts }) => {
  const c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d');
  g.fillStyle = 'rgb(7,20,24)'; g.fillRect(0, 0, px, px); pts.sort((a, b) => a[2] - b[2]);
  for (const [x, y, , r, gr, b] of pts) { g.fillStyle = `rgb(${r},${gr},${b})`; g.beginPath(); g.arc((x / w + .5) * px, (.5 - y / w) * px, rad, 0, 2 * Math.PI); g.fill(); }
  return [c.toDataURL('image/webp', .82), c.toDataURL('image/png')];
}'''


async def main():
    path = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=path)
        page = await browser.new_page()
        for name in ('ratio', 'even', 'step1', 'step2', 'step3'):
            webp, png = await page.evaluate(DRAW, json.loads((SRC / f'{name}.json').read_text()))
            (OUT / f'{name}.webp').write_bytes(base64.b64decode(webp.split(',', 1)[1]))
            (SRC / f'{name}.png').write_bytes(base64.b64decode(png.split(',', 1)[1]))
            print(name, (OUT / f'{name}.webp').stat().st_size, 'bytes')
        await browser.close()

asyncio.run(main())
