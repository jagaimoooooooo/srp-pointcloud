from b5 import *
async def main():
    async with async_playwright() as p:
        serve(8192,'site')
        b,pg=await page(p,8192,900,700);await pg.evaluate("document.querySelector('#stage').style.height='200px';document.getElementById('demo').scrollIntoView()");await pg.wait_for_function('window.eng',timeout=60000);await pg.select_option('#preset','light');await pg.wait_for_timeout(2000);await pg.select_option('#net','5,100');await pg.wait_for_timeout(500)
        await pg.evaluate("""()=>{const P=eng.srp.pool,run=P.run.bind(P);window.D={jobs:0,out:0,dec:0,first:0};P.run=(m,...a)=>{if(m.parts&&m.job!=='pick'){D.jobs++;m.count.slice(0,m.parts.length).forEach((c,i)=>{D.dec+=c;if(i>=m.from)D.out+=c})}return run(m,...a)};fly(false);document.getElementById('run').click()}""")
        for i in range(200):
            await pg.wait_for_timeout(1000);r=await pg.evaluate('window.lastResult||null')
            if r:break
        print(await pg.evaluate('D'),r and r['srp']);await b.close()
asyncio.run(main())
