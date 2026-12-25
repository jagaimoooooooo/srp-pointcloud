from t import *
async def main():
    async with async_playwright() as p:
        serve(8301,ranged='r' in sys.argv)
        b,pg=await page(p,8301,1280,800);await pg.evaluate("document.getElementById('demo').scrollIntoView()");await pg.wait_for_function('window.eng',timeout=60000);await pg.select_option('#preset','light');await pg.wait_for_timeout(600)
        await pg.evaluate("fly(false);cam.dist=430;cam.pitch=.65;cam.yaw=-.8;cam.x=cam.y=0");
        for i in range(3):
            await pg.wait_for_timeout([700,2500,5000][i]);print(await pg.evaluate("Object.fromEntries(['copc','tiles','srp'].map(k=>[k,[eng[k].shown,eng[k].want,(eng[k].bytes/1e6).toFixed(2),(eng[k].mem/1e6).toFixed(1),eng[k].reqs,(eng[k].ms/1e3).toFixed(2),eng[k].jobs.size,eng[k].up.length]]))"))
        await pg.screenshot(path='/tmp/w/s1.png');q=await pg.evaluate("(()=>{const r=document.getElementById('v-srp').getBoundingClientRect();return[r.left+r.width*.5,r.top+r.height*.45]})()");await pg.mouse.click(*q);await pg.wait_for_timeout(9000);print(await pg.inner_text('#info'));await b.close()
asyncio.run(main())
