# How it feels on a phone: gestures on the default page, sampled at every frame. No drawing, HTTP/2, a slowed CPU
# usage: python3 bench/feel.py <port> <mbps,ms> <cpu slowdown> <name>=<viewer folder> ...   e.g. 8500 30,40 4 old=../old/viewer new=viewer
# SRP_H2: a script started as `node script <folder> <port>` that serves the folder over HTTPS and HTTP/2 with byte ranges
import asyncio,os,sys,subprocess
from playwright.async_api import async_playwright
port=int(sys.argv[1]); mb,ms=map(float,sys.argv[2].split(',')); cpu=float(sys.argv[3])
JS="""async()=>{const e=eng.srp,wait=t=>new Promise(r=>setTimeout(r,t)),out=[];fly(false);
const seg=async(name,dur,to,hold)=>{const a={...cam},t0=performance.now(),b0=e.bytes,r0=e.reqs,L=[];let prev=t0,full=null,base=null,run=true;
 const tick=()=>{if(!run)return;const n=performance.now(),d=n-prev;prev=n;L.push([d,e.want?1-e.shown/e.want:1,e.base?1-e.baseHave/e.base:0]);const s=n-t0-dur;if(s>50){if(base===null&&e.baseHave>=e.base*.98&&!e.indexing)base=s;if(full===null&&e.shown>=e.want*.98&&!e.indexing&&e.want)full=s;}requestAnimationFrame(tick)};requestAnimationFrame(tick);
 for(;;){const f=Math.min(1,(performance.now()-t0)/dur),g=f*f*(3-2*f);for(const k in to)cam[k]=k=='dist'?a.dist*(to.dist/a.dist)**g:a[k]+(to[k]-a[k])*g;if(f>=1)break;await new Promise(requestAnimationFrame)}
 const lim=performance.now()+hold;while(performance.now()<lim&&full===null)await wait(30);run=false;const T=L.reduce((s,l)=>s+l[0],0);
 out.push([name,Math.round(base??-1),Math.round(full??-1),+(100*L.reduce((s,l)=>s+l[0]*l[1],0)/T).toFixed(1),+(100*L.reduce((s,l)=>s+l[0]*l[2],0)/T).toFixed(1),+((e.bytes-b0)/1e6).toFixed(2),e.reqs-r0,+(L.length/T*1e3).toFixed(0)]);await wait(1500)};
const y=cam.yaw;
await seg('zoom in',700,{dist:350,pitch:.7},8000);await seg('turn 60',600,{yaw:cam.yaw+1.05},8000);await seg('turn back',600,{yaw:cam.yaw-1.05},8000);await seg('pan',600,{x:150,y:-150},8000);await seg('close',700,{dist:90},8000);await seg('zoom out',700,{dist:350},8000);await seg('pan back',600,{x:0,y:0},8000);
return out}"""
async def one(p,i,tag,d):
    s=subprocess.Popen(['node',os.environ['SRP_H2'],d,str(port+i)]); await asyncio.sleep(.4)
    b=await p.chromium.launch(executable_path='/opt/pw-browsers/chromium',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--ignore-certificate-errors']); pg=await b.new_page(viewport={'width':390,'height':844},device_scale_factor=2.6,ignore_https_errors=True)
    await pg.add_init_script("for(const k of ['drawArrays','drawElements'])WebGL2RenderingContext.prototype[k]=()=>{};Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});setInterval(()=>{const e=self.eng?.srp;if(!e||self.T3)return;self.T1??=performance.now();fly(false);cam.dist=1200;cam.pitch=.8;cam.yaw=-.8;if(e.shown>0)self.T2??=performance.now();if(e.want>0&&e.shown>=e.want*.98&&!e.indexing)self.T3=performance.now()},20)")
    c=await pg.context.new_cdp_session(pg); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions',{'offline':False,'latency':ms,'downloadThroughput':mb*125e3,'uploadThroughput':mb*125e3}); await c.send('Emulation.setCPUThrottlingRate',{'rate':cpu})
    try:
        await pg.goto(f'https://localhost:{port+i}/#demo',wait_until='commit'); await pg.wait_for_selector('#demo'); await pg.evaluate("document.getElementById('demo').scrollIntoView()"); await pg.wait_for_function('self.T3',timeout=60000)
        r=await pg.evaluate('[T1,T2,T3].map(Math.round)'); print(tag,'open: engine, first points, full (ms)',r,'MB',round(await pg.evaluate('eng.srp.bytes/1e6'),2)); await pg.wait_for_timeout(800)
        o=await pg.evaluate('('+JS+')()'); print(tag,'gesture | base ms | full ms | missing % | holes % | MB | req | fps'); [print('  ',*x) for x in o]; print('   sum full',sum(x[2] for x in o),'mean missing',round(sum(x[3] for x in o)/len(o),1),'MB',round(sum(x[5] for x in o),2),'decode ms',await pg.evaluate('Math.round(eng.srp.ms)'),flush=True)
    finally: await b.close(); s.kill(); s.wait()
async def main():
    async with async_playwright() as p:
        for i,a in enumerate(sys.argv[4:]): await one(p,i,*a.split('=',1))
asyncio.run(main())
