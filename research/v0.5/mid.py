from t import *
async def main():
    async with async_playwright() as p:
        serve(8303)
        b,pg=await page(p,8303,1280,800);await pg.evaluate("document.getElementById('demo').scrollIntoView()");await pg.wait_for_function('window.eng',timeout=60000);await pg.select_option('#preset','light');await pg.select_option('#tmode','meshopt');await pg.wait_for_timeout(2500);await pg.evaluate("fly(false);cam.dist=430;cam.pitch=.65;cam.yaw=-.8;cam.x=cam.y=0");await pg.select_option('#net','5,100')
        for i in range(2):
            await pg.wait_for_timeout(1300);await pg.screenshot(path=f'/tmp/w/m{i}.png',clip={'x':0,'y':265,'width':1280,'height':515})
        await b.close()
asyncio.run(main())
