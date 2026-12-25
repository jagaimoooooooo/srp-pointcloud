from t import *
async def one(p,port,net,extra="",patch=None):
    b,pg=await page(p,port,900,700,patch);await pg.wait_for_function('window.eng',timeout=60000);await pg.evaluate("document.querySelector('#stage').style.height='200px'");await pg.select_option('#preset','light');await pg.select_option('#net',net);await pg.wait_for_timeout(800);await pg.evaluate("fly(false);"+extra)
    await pg.evaluate("document.getElementById('run').click()")
    for i in range(400):
        await pg.wait_for_timeout(1000)
        r=await pg.evaluate('window.lastResult||null')
        if r: break
        if i%30==29: print(net,i,await pg.inner_text('#run'),flush=True)
    await b.close();return r
if __name__=='__main__':
    async def main():
        async with async_playwright() as p:
            serve(8181)
            for net in sys.argv[1:]:
                r=await one(p,8181,net);print(net,{k:{q:round(v[q],2) for q in v} for k,v in r.items()} if r else None,flush=True)
    asyncio.run(main())
