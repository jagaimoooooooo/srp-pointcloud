import asyncio,threading,http.server,functools,json,sys
from playwright.async_api import async_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8125),functools.partial(Q,directory='site'));threading.Thread(target=srv.serve_forever,daemon=True).start()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg=await b.new_page(viewport={'width':720,'height':700});pg.on('pageerror',lambda e:print('ERR',str(e)[:500]))
        await pg.goto('http://127.0.0.1:8125/index.html');await pg.wait_for_function('window.eng',timeout=60000)
        await pg.select_option('#preset','light');await pg.evaluate("document.querySelector('#views').style.height='150px';stopFly();cam.dist=16000")
        await pg.select_option('#tmode','meshopt');await pg.wait_for_function("document.getElementById('tmode').value=='meshopt'&&!document.getElementById('tmode').disabled");await pg.click('#run');await pg.wait_for_function('window.lastResult',timeout=400000);r=await pg.evaluate('lastResult');print(json.dumps(r,indent=0))
        await pg.evaluate("document.querySelector('#views').style.height='';cam.dist=700;cam.pitch=.7");await pg.wait_for_timeout(7000);await pg.screenshot(path='/tmp/m1.png',full_page=True)
        await pg.set_viewport_size({'width':390,'height':800});await pg.wait_for_timeout(3000);print('overflow',await pg.evaluate('document.documentElement.scrollWidth'));await pg.screenshot(path='/tmp/m2.png');await b.close()
asyncio.run(main())
