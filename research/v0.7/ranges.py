"""The file maps of the site ("近づくほど、後ろまで読む" and the hero): which bytes of viewer/demo-srp.bin the viewer reads for each view.
Opens ?srp=demo-srp.bin (SRP alone) at 1440 x 900 with the cameras of research/v0.6/shots.py, waits until the view is complete, and
collects the segments and exact low bits of the drawn nodes. With --write it puts the numbers into viewer/index.html (const F, S, R, edge).
The pictures (viewer/img) are not taken again: the points are the same as in 0.6. usage: python research/v0.7/ranges.py [--write]
"""
import asyncio, json, os, re, subprocess, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'test'))
from playwright.async_api import async_playwright
from browser import PUBLIC, open_demo, serve

ROOT = os.path.join(PUBLIC, '..')
VIEWS = (('far', 14500, .8, -.8, 0, 0, '1.5'), ('d1', 2600, .75, -.8, 0, 0, '1.5'), ('d2', 900, .72, -.8, 0, 0, '1.5'), ('d3', 330, .6, -.8, 0, -40, '1.5'), ('d4', 75, .42, -.8, -30, -60, '1.5'), ('hero', 560, .62, -.8, -25, -20, '0.5'))
COLLECT = """(()=>{const e=eng.srp;let by=0,rg=[];for(const s of e.state.values()){if(!s.drawn)continue;for(let i=0;i<s.done;i++){rg.push([s.nd.seg[i],s.nd.segLen[i]]);by+=s.nd.segLen[i]}const f=s.fineB?s.fineB.length:0;if(f){rg.push([s.nd.fine,f]);by+=f}}rg.sort((a,b)=>a[0]-b[0]);const m=[];for(const[o,l]of rg){const q=m.at(-1);if(q&&o-q[1]<30000)q[1]=Math.max(q[1],o+l);else m.push([o,o+l])}return{bytes:by,points:e.shown,ranges:m}})()"""
FILE = """import(process.argv[1]).then(F=>{const fs=require('fs'),z=require('zlib'),f=fs.readFileSync(process.argv[2]),h=F.readHeader(f);F.readDirectory(h,z.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const nd=h.trees[0].find(n=>n.d===4&&n.n>12000);console.log(JSON.stringify({len:h.fileLen,edge:[h.regions.fine,h.regions.style,h.regions.cold],click:[[nd.style,nd.style+nd.styleLen],[nd.cold,nd.cold+nd.coldLen]]}))})"""


async def views():
    out, errors = {}, []
    async with async_playwright() as p:
        browser, pg = await open_demo(p, serve() + '?srp=demo-srp.bin', 1440, 900, errors)
        await pg.add_style_tag(content='#stage{position:fixed!important;inset:0!important;height:900px!important;z-index:99}#views{border:0!important}')
        for i, c in {'copies': '1', 'budget': '20', 'tau': '1'}.items():
            await pg.select_option('#' + i, c)
        for name, d, pi, yaw, x, y, tau in VIEWS:
            await pg.select_option('#tau', tau)
            await pg.wait_for_timeout(300)
            await pg.evaluate(f'fly(false);cam.dist={d};cam.pitch={pi};cam.yaw={yaw};cam.x={x};cam.y={y}')
            await pg.wait_for_timeout(400)
            for _ in range(80):
                await pg.wait_for_timeout(400)
                if await pg.evaluate('eng.srp.want===0||eng.srp.shown>=eng.srp.want&&eng.srp.jobs.size===0&&eng.srp.up.length===0'):
                    break
            await pg.wait_for_timeout(1300)
            out[name] = await pg.evaluate(COLLECT)
            print(name, out[name]['bytes'], out[name]['points'], len(out[name]['ranges']))
        await browser.close()
    if errors:
        sys.exit(f'page errors: {errors}')
    return out


def main():
    sh = asyncio.run(views())
    fmt = 'file:///' + os.path.abspath(os.path.join(ROOT, 'lib', 'core', 'format.mjs')).replace('\\', '/')
    J = json.loads(subprocess.run(['node', '-e', FILE, fmt, os.path.join(PUBLIC, 'demo-srp.bin')], capture_output=True, text=True, check=True).stdout)
    js = lambda v: json.dumps(v, separators=(',', ':'))
    S = [[d, sh[n]['bytes'], sh[n]['points'], n] for n, d in (('d1', 2600), ('d2', 900), ('d3', 330), ('d4', 75))]
    R = {n: sh[n]['ranges'] for n in ('hero', 'd1', 'd2', 'd3', 'd4')}
    R['click'] = J['click']
    print(json.dumps({'F': J['len'], 'S': S, 'edge': J['edge']}))
    if '--write' in sys.argv:
        path = os.path.join(PUBLIC, 'index.html')
        s = open(path, encoding='utf8').read()
        s, n = re.subn(r"const F = \d+, S = .*?, R = \{.*?\}, \$ = i", lambda m: f"const F = {J['len']}, S = {js(S)}, R = {js(R)}, $ = i", s)
        assert n == 1
        s, n = re.subn(r"edge = \[[^\]]*\]", f"edge = {js(J['edge'])}", s)
        assert n == 1
        open(path, 'w', encoding='utf8', newline='\n').write(s)
        print('wrote', path)


main()
