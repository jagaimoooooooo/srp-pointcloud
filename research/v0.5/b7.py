from b5 import *
async def main():
    async with async_playwright() as p:
        serve(8191,sys.argv[1])
        for net,tm in(('5,100','meshopt'),('100,20','meshopt'),('5,100','plain'),('100,20','plain')):
            b,pg=await page(p,8191,900,700);await pg.evaluate("document.querySelector('#stage').style.height='200px';document.getElementById('demo').scrollIntoView()");await pg.wait_for_function('window.eng',timeout=60000);await pg.select_option('#preset','light');await pg.select_option('#tmode',tm);await pg.wait_for_timeout(2500);await pg.select_option('#net',net);await pg.wait_for_timeout(800);await pg.evaluate("fly(false);document.getElementById('run').click()")
            for i in range(300):
                await pg.wait_for_timeout(1000);r=await pg.evaluate('window.lastResult||null')
                if r:break
            print(net,tm,json.dumps({k:{q:round(v[q],2) for q in v} for k,v in r.items()} if r else None),flush=True);await b.close()
asyncio.run(main())
