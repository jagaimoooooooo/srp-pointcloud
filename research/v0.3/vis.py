import asyncio,threading,http.server,functools,json
from playwright.async_api import async_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8132),functools.partial(Q,directory='site'));threading.Thread(target=srv.serve_forever,daemon=True).start()
JS="""(()=>{const {gl,matrices,select,tileOff}=dbg,W=640,H=720,m=matrices(W,H),e=eng.srp;
 const sh=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw gl.getShaderInfoLog(o);return o};
 const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in uint hi; uniform mat4 vp; uniform vec3 off; uniform float unit,mul,size,lo_px; void main(){vec3 h=vec3(float(hi&1023u),float(hi>>10&1023u),float(hi>>20&1023u));gl_Position=vp*vec4((h+.5)*mul*unit+off,1.);gl_PointSize=clamp(size/gl_Position.w,lo_px,7.);}`));
 gl.attachShader(p,sh(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float; uniform vec4 id; out vec4 o; void main(){o=id;}`));gl.linkProgram(p);gl.useProgram(p);const L=n=>gl.getUniformLocation(p,n);
 const fb=gl.createFramebuffer(),tx=gl.createTexture(),rb=gl.createRenderbuffer();gl.bindTexture(gl.TEXTURE_2D,tx);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,W,H);gl.bindRenderbuffer(gl.RENDERBUFFER,rb);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,W,H);gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tx,0);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rb);
 gl.disable(gl.SCISSOR_TEST);gl.viewport(0,0,W,H);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniformMatrix4fv(L('vp'),false,m.M);gl.uniform1f(L('size'),m.focal*.42);gl.uniform1f(L('unit'),0.003048);
 const nodes=new Map();let i=0;for(const s of e.state.values()){if(!s.vao||s.stamp!==e.stamp)continue;const k=s.c*4096+s.nd.id;let q=nodes.get(k);if(!q)nodes.set(k,q={i:++i,pts:0,px:0,kids:s.nd.kids.length});q.pts+=s.m;const[ox,oy]=tileOff(s.c),nd=s.nd;gl.uniform3f(L('off'),nd.ox+ox-m.eye[0],nd.oy+oy-m.eye[1],nd.oz-m.eye[2]);gl.uniform1f(L('mul'),2**nd.lb);gl.uniform1f(L('lo_px'),s.last===0?2.4:s.last===1?2:1.5);gl.uniform4f(L('id'),(q.i&255)/255,(q.i>>8&255)/255,(q.i>>16&255)/255,1);gl.bindVertexArray(s.vao);gl.drawArrays(gl.POINTS,0,s.m)}
 const b=new Uint8Array(W*H*4);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,b);const cnt=new Map();let cov=0;for(let j=0;j<b.length;j+=4)if(b[j+3]){cov++;const d=b[j]|b[j+1]<<8|b[j+2]<<16;cnt.set(d,(cnt.get(d)||0)+1)}
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.clearColor(0,.122,.106,1);let P=0,h0=0,h1=0,n0=0;for(const q of nodes.values()){const c=cnt.get(q.i)||0;P+=q.pts;if(!c){h0+=q.pts;n0++}else if(c<q.pts*.05)h1+=q.pts}
 return{nodes:nodes.size,hiddenNodes:n0,points:P,hiddenPts:(100*h0/P).toFixed(0)+'%',under5pctVisible:(100*h1/P).toFixed(0)+'%',coveredPx:(100*cov/W/H).toFixed(0)+'%'}})()"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg=await b.new_page(viewport={'width':1200,'height':760});pg.on('pageerror',lambda e:print('ERR',str(e)[:300]))
        src=open('site/app.js').read().replace("self.eng = eng;","self.eng = eng; self.dbg = { select, matrices, draw, gl, prog, tileOff, opt, KEYS };")
        await pg.route('**/app.js',lambda r:r.fulfill(body=src,content_type='text/javascript'))
        await pg.goto('http://127.0.0.1:8132/index.html');await pg.wait_for_function('window.eng',timeout=60000)
        await pg.select_option('#net','0,0');await pg.select_option('#copies','25');await pg.select_option('#budget','10');await pg.evaluate("document.querySelector('#views').style.height='720px';stopFly();eng.copc.plan=eng.tiles.plan=()=>{}")
        for tau in('1','0.5'):
            await pg.select_option('#tau',tau)
            for d,pi,x,y in((900,.8,0,0),(250,.5,0,0),(120,.25,0,0),(60,.12,-150,60),(200,.15,-200,-150)):
                await pg.evaluate(f"cam.dist={d};cam.pitch={pi};cam.x={x};cam.y={y};cam.yaw=-.8")
                for _ in range(40):
                    await pg.wait_for_timeout(700)
                    if await pg.evaluate("eng.srp.want>0&&eng.srp.shown>=eng.srp.want*.995"):break
                try: print('tau',tau,'dist',d,'pitch',pi,json.dumps(await pg.evaluate(JS)))
                except Exception as x: print('fail',str(x)[:300])
        await b.close()
asyncio.run(main())
