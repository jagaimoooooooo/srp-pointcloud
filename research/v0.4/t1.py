from t import *
async def main():
    async with async_playwright() as p:
        for port,ranged in((8141,False),(8142,True)):
            serve(port,ranged=ranged);b,pg=await page(p,port);await pg.wait_for_function('window.eng||document.getElementById("load-p").hidden',timeout=90000);print('mode',await pg.evaluate("document.getElementById('net').value"),await pg.inner_text('#load-t'))
            await pg.select_option('#preset','light');await pg.wait_for_timeout(500);await pg.evaluate("fly(false);cam.dist=420;cam.pitch=.7;cam.yaw=-.8;cam.x=cam.y=0");await pg.wait_for_timeout(9000)
            st="Object.values(eng).map(e=>[e.key,e.shown,e.want,(e.bytes/1e6).toFixed(1)+'MB',e.reqs+'req',e.ms|0,(e.mem/1e6).toFixed(1)+'MBmem',(e.held/1e6).toFixed(1),e.jobs.size].join(' '))";print(await pg.evaluate(st))
            await pg.screenshot(path=f'/tmp/n{int(ranged)}.png');await pg.evaluate("cam.dist=80;cam.pitch=.4");await pg.wait_for_timeout(6000);print(await pg.evaluate(st));r=await pg.evaluate("(()=>{const b=document.getElementById('v-srp').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height*.7]})()");await pg.mouse.click(*r);await pg.wait_for_timeout(3500);print(await pg.inner_text('#info'))
            await pg.evaluate("cam.dist=1500;cam.pitch=.7");await pg.wait_for_timeout(5000);print(await pg.evaluate(st));await pg.evaluate("cam.dist=420");await pg.wait_for_timeout(6000);print(await pg.evaluate(st));await pg.screenshot(path=f'/tmp/n{int(ranged)}b.png');await b.close()
asyncio.run(main())
