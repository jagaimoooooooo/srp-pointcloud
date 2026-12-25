from t import *
async def main():
    async with async_playwright() as p:
        serve(8311,ranged=True)
        for w,h,n in((1280,800,'w'),(390,844,'m')):
            b,pg=await page(p,8311,w,h);await pg.wait_for_timeout(1500);await pg.screenshot(path=f'/tmp/{n}1.png');print(n,'overflow',await pg.evaluate('[document.documentElement.scrollWidth,innerWidth]'))
            await pg.evaluate("document.getElementById('demo').scrollIntoView()");await pg.wait_for_function('window.eng',timeout=60000);await pg.select_option('#preset','light');await pg.wait_for_timeout(500);await pg.evaluate("fly(false);cam.dist=430;cam.pitch=.65;cam.yaw=-.8;cam.x=cam.y=0");await pg.wait_for_timeout(7000);await pg.screenshot(path=f'/tmp/{n}2.png')
            await pg.evaluate("fly(false)");await pg.screenshot(path=f'/tmp/{n}f.png',full_page=True);await b.close()
asyncio.run(main())
