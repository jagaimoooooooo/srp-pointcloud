# where does a frame go under the heavy presets, and how many of the drawn nodes are actually visible?
import asyncio,threading,http.server,functools,json
from playwright.async_api import async_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8131),functools.partial(Q,directory='site'));threading.Thread(target=srv.serve_forever,daemon=True).start()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg=await b.new_page(viewport={'width':900,'height':700});pg.on('pageerror',lambda e:print('ERR',str(e)[:300]))
        src=open('site/app.js').read()
        src=src.replace("self.eng = eng;","self.eng = eng; self.dbg = { select, matrices, draw, gl, prog, tileOff, opt, KEYS };")
        await pg.route('**/app.js',lambda r:r.fulfill(body=src,content_type='text/javascript'))
        await pg.goto('http://127.0.0.1:8131/index.html');await pg.wait_for_function('window.eng',timeout=60000)
        await pg.evaluate("document.querySelector('#views').style.height='120px';stopFly()")
        for pre in ('heavy','extreme','max'):
            await pg.select_option('#preset',pre)
            for d,pi in((900,.7),(250,.5),(120,.25)):
                await pg.evaluate(f"cam.dist={d};cam.pitch={pi};cam.x=0;cam.y=0;cam.yaw=-.8");await pg.wait_for_timeout(500)
                r=await pg.evaluate("""(()=>{const m=dbg.matrices(640,720);const T=(f,n=8)=>{let t=performance.now(),r;for(let i=0;i<n;i++)r=f();return[(performance.now()-t)/n,r]};const[a,w]=T(()=>dbg.select(m));const pts=w.reduce((s,x)=>s+x.m,0);const o={select:a.toFixed(1),nodes:w.length,ptsM:(pts/1e6).toFixed(1)};for(const k of dbg.KEYS){const e=eng[k];const s=e.request;e.request=()=>{};const[p]=T(()=>e.plan(w,dbg.opt().budget),4);e.request=s;o['plan_'+k]=p.toFixed(1)}return o})()""");print(pre,d,json.dumps(r))
        await b.close()
asyncio.run(main())
