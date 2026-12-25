import asyncio,http.server,functools,threading,json,sys,os,re
from playwright.async_api import async_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    ranged=False
    def log_message(self,*a):pass
    def do_GET(self):
        r=self.headers.get('Range')
        if r and Q.ranged:
            p=self.translate_path(self.path.split('?')[0])
            if os.path.isfile(p):
                a,b=re.match(r'bytes=(\d+)-(\d+)',r).groups();n=os.path.getsize(p);a=int(a);b=min(int(b),n-1);self.send_response(206);self.send_header('Content-Range',f'bytes {a}-{b}/{n}');self.send_header('Content-Length',str(b-a+1));self.end_headers();f=open(p,'rb');f.seek(a);self.wfile.write(f.read(b-a+1));return
        return super().do_GET()
def serve(port,d='site',ranged=False):
    Q.ranged=ranged;s=http.server.ThreadingHTTPServer(('127.0.0.1',port),functools.partial(Q,directory=d));threading.Thread(target=s.serve_forever,daemon=True).start()
async def page(p,port,w=1200,h=800,patch=None):
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']);pg=await b.new_page(viewport={'width':w,'height':h});seen=set()
    pg.on('console',lambda m:(seen.add(m.text[-60:]),print('LOG',m.text[:300])) if m.type in('error','warning') and m.text[-60:] not in seen and 'ReadPixels' not in m.text and '404' not in m.text and 'ERR_TUNNEL' not in m.text else None);pg.on('pageerror',lambda e:print('ERR',str(e)[:400]))
    if patch:
        src=patch(open('site/app.js').read());await pg.route('**/app.js',lambda r:r.fulfill(body=src,content_type='text/javascript'))
    await pg.goto(f'http://127.0.0.1:{port}/index.html');return b,pg
