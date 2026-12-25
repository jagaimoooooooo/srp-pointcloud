from t import *
async def bench(p,port,label,patch,pre):
    b,pg=await page(p,port,900,700,patch);await pg.wait_for_function('window.eng',timeout=90000);await pg.evaluate("document.querySelector('#views').style.height='200px';document.querySelector('#stage').style.height='200px'");await pre(pg)
    await pg.click('#run');await pg.wait_for_function('window.lastResult',timeout=900000);r=await pg.evaluate('lastResult');print(label,{k:{q:round(v[q],2) for q in v if q in('full','base','settle','mb','req','ms','mem','gpu')} for k,v in r.items()},flush=True);await b.close()
async def main():
    async with async_playwright() as p:
        serve(8151);serve(8152,'site_v3')
        for net in sys.argv[1:]:
            async def new(pg):
                await pg.select_option('#preset','light');await pg.select_option('#net',net);await pg.wait_for_timeout(500);await pg.evaluate("fly(false);cam.dist=16000")
            await bench(p,8151,'new '+net,None,new)
asyncio.run(main())
