from t import *
from PIL import Image
import numpy as np
async def main():
    async with async_playwright() as p:
        serve(8302,ranged=True)
        for f in ('1.2','1.4','1.6'):
            b,pg=await page(p,8302,1280,800,lambda s:s.replace('|| nd.fill) * 1.2)',f'|| nd.fill) * {f})'));await pg.evaluate("document.getElementById('demo').scrollIntoView()");await pg.wait_for_function('window.eng',timeout=60000);await pg.select_option('#preset','light');await pg.wait_for_timeout(500);o=[]
            for d,pi in((430,.65),(700,.8),(200,.6)):
                await pg.evaluate(f"fly(false);cam.dist={d};cam.pitch={pi};cam.yaw=-.8;cam.x=cam.y=0");await pg.wait_for_timeout(7000);await pg.screenshot(path='/tmp/w/h.png');im=np.asarray(Image.open('/tmp/w/h.png').convert('RGB')).astype(int);g=(abs(im-[7,20,30]).sum(2)<6);o.append([round(100*g[400:640,x+60:x+366].mean(),2) for x in(0,427,854)])
            print(f,o);await b.close()
asyncio.run(main())
