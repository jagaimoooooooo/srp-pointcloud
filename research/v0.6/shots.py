from t import *
async def main():
    async with async_playwright() as p:
        serve(8161,ranged=True)
        patch=lambda s:s.replace("KEYS = ['copc', 'tiles', 'srp'], NAME","KEYS = ['srp'], NAME")
        b,pg=await page(p,8161,1440,900,patch);await pg.add_style_tag(content='#stage{position:fixed!important;inset:0!important;height:900px!important;z-index:99;background:#07141e}#views{border:0!important}');await pg.evaluate("document.getElementById('demo').scrollIntoView()");await pg.wait_for_function('window.eng',timeout=60000)
        await pg.evaluate("document.body.style.background='#000';document.getElementById('v-copc').remove();document.getElementById('v-tiles').remove();document.getElementById('views').style.gridTemplateColumns='1fr';for(const e of document.querySelectorAll('.v > *'))e.style.visibility='hidden';document.getElementById('stage').style.height='900px'")
        for i,c in {'copies':'1','budget':'20','tau':'1'}.items(): await pg.select_option('#'+i,c)
        out=[]
        for name,d,pi,yaw,x,y,tau in(('far',14500,.8,-.8,0,0,'1.5'),('d1',2600,.75,-.8,0,0,'1.5'),('d2',900,.72,-.8,0,0,'1.5'),('d3',330,.6,-.8,0,-40,'1.5'),('d4',75,.42,-.8,-30,-60,'1.5'),('hero',560,.62,-.8,-25,-20,'0.5')):
            await pg.select_option('#tau',tau);await pg.wait_for_timeout(300);await pg.evaluate(f"fly(false);cam.dist={d};cam.pitch={pi};cam.yaw={yaw};cam.x={x};cam.y={y}");await pg.wait_for_timeout(400)
            for _ in range(60):
                await pg.wait_for_timeout(400)
                if await pg.evaluate("eng.srp.want===0||eng.srp.shown>=eng.srp.want&&eng.srp.jobs.size===0&&eng.srp.up.length===0"):break
            await pg.wait_for_timeout(1300)
            r=await pg.evaluate("""(()=>{const e=eng.srp,H=e.state.size?null:null;let by=0,rg=[];for(const s of e.state.values()){if(!s.drawn)continue;for(let i=0;i<s.done;i++){rg.push([s.nd.seg[i],s.nd.segLen[i]]);by+=s.nd.segLen[i]}if(s.low){rg.push([s.nd.fine,s.nd.fineLen]);by+=s.nd.fineLen}}rg.sort((a,b)=>a[0]-b[0]);const m=[];for(const[o,l]of rg){const q=m.at(-1);if(q&&o-q[1]<30000)q[1]=Math.max(q[1],o+l);else m.push([o,o+l])}return{bytes:by,points:e.shown,ranges:m}})()""");r['name']=name;r['dist']=d;out.append(r);print(name,r['bytes'],r['points'],len(r['ranges']))
            await pg.screenshot(path=f'/tmp/{name}.png',clip={'x':0,'y':0,'width':1440,'height':900})
        json.dump(out,open('/tmp/shots.json','w'));await b.close()
asyncio.run(main())
