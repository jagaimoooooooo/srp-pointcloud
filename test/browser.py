"""Shared by test/viewer.py and bench/viewer.py: a local server and a Chrome window without a GPU.

Set CHROME to the path of the browser if Playwright has not installed one.
"""
import functools, http.server, os, re, shutil, threading

WINDOWS_CHROME = [os.path.expandvars(p) for p in (r'%ProgramFiles%\Google\Chrome\Application\chrome.exe', r'%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe', r'%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe')]
PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'viewer')


class Handler(http.server.SimpleHTTPRequestHandler):
    ranged = True  # False: like a host without Range support, the page then loads whole files and simulates the line

    def log_message(self, *a):
        pass

    def do_GET(self):
        m = re.match(r'bytes=(\d+)-(\d+)', self.headers.get('Range') or '')
        p = self.translate_path(self.path.split('?')[0])
        if not (m and self.ranged and os.path.isfile(p)):
            return super().do_GET()
        n = os.path.getsize(p)
        a, b = int(m[1]), min(int(m[2]), n - 1)
        self.send_response(206)
        self.send_header('Content-Range', f'bytes {a}-{b}/{n}')
        self.send_header('Content-Length', str(b - a + 1))
        self.end_headers()
        with open(p, 'rb') as f:
            f.seek(a)
            self.wfile.write(f.read(b - a + 1))


def serve(directory=PUBLIC, ranged=True):
    kind = type('H', (Handler,), {'ranged': ranged})
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(kind, directory=directory))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    page = 'webgl.html' if os.path.isfile(os.path.join(directory, 'webgl.html')) else 'index.html'  # the WebGL page; index.html until #93 (older sites in bench/run.mjs)
    return f'http://127.0.0.1:{s.server_address[1]}/{page}'


async def open_demo(p, url, width, height, errors):
    path = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or next((c for c in WINDOWS_CHROME if os.path.isfile(c)), None)
    browser = await p.chromium.launch(executable_path=path, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    page = await browser.new_page(viewport={'width': width, 'height': height})
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.evaluate("document.getElementById('demo').scrollIntoView()")  # the demo starts when it comes into view
    await page.wait_for_function('window.eng', timeout=60000)
    return browser, page
