from t import *
async def main():
    async with async_playwright() as p:
        serve(8171);b,pg=await page(p,8171,900,700);await pg.wait_for_function('window.eng',timeout=90000);await pg.evaluate("document.querySelector('#stage').style.height='200px'");await pg.select_option('#preset','light');await pg.wait_for_timeout(500);await pg.evaluate("fly(false)")
        st="Object.values(eng).map(e=>[e.key,e.shown,e.want,e.baseHave,e.base,(e.bytes/1e6).toFixed(1)+'MB',e.reqs,'est',(e.est/1e6).toFixed(1),'jobs',e.jobs.size,'fl',e.flight,'ask',e.ask.length,'up',e.up.length,'busy',e.pool.w.map(w=>w.busy)].join(' ')).join('\\n')"
        await pg.evaluate("cam.dist=160;cam.pitch=.6;cam.x=-500;cam.y=220")
        for i in range(6): await pg.wait_for_timeout(1500);print(i,await pg.evaluate(st))
        await b.close()
asyncio.run(main())
