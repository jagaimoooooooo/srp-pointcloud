import asyncio,sys,json,threading,http.server,functools
from playwright.async_api import async_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8123),functools.partial(Q,directory='site'));threading.Thread(target=srv.serve_forever,daemon=True).start()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg=await b.new_page(viewport={'width':1200,'height':900});seen=set();pg.on('console',lambda m:(seen.add(m.text[-60:]),print('LOG',m.text[:300])) if m.type in('error','warning') and m.text[-60:] not in seen and 'ReadPixels' not in m.text else None);pg.on('pageerror',lambda e:print('ERR',str(e)[:500]))
        await pg.goto('http://127.0.0.1:8123/index.html');await pg.wait_for_function('window.eng||document.getElementById("load-p").hidden',timeout=60000)
        await pg.select_option('#preset','light')
        await pg.evaluate("stopFly();cam.dist=420;cam.pitch=.7;cam.yaw=-.8")
        await pg.wait_for_timeout(9000);print(await pg.evaluate("Object.values(eng).map(e=>[e.key,e.shown,e.want,e.state.size,(e.bytes/1e6).toFixed(1),e.reqs,e.ms|0,(e.gpu/1e6)|0].join(' '))"),await pg.inner_text('#load-t'))
        await pg.screenshot(path='/tmp/s1.png')
        await pg.evaluate("cam.dist=90;cam.pitch=.5");await pg.wait_for_timeout(6000)
        r=await pg.evaluate("(()=>{const b=document.getElementById('v-srp').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height*.6]})()");await pg.mouse.click(*r);await pg.wait_for_timeout(3000);print(await pg.inner_text('#info'))
        await pg.screenshot(path='/tmp/s2.png');await b.close()
asyncio.run(main())
