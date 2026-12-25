import re,json,shutil,sys
S='site_v5/';D='site/'
f=open('v6/format.mjs').read();names=re.findall(r'^export (?:async )?(?:const|function) (\w+)',f,re.M);m=re.search(r'^export const (MAGIC.*?);',f,re.M).group(1);names+=re.findall(r'(\w+) = ',m);names=sorted(set(names))
open(D+'format.js','w').write("// SRP v0.6 draft reader (same code as the converter uses)\nself.SRP = (() => {\n"+re.sub(r'^export ','',f,flags=re.M)+"return { "+', '.join(names)+" };\n})();\n")
def R(s,a,b,n=1):
    assert s.count(a)==n,(s.count(a),a[:100]);return s.replace(a,b)
w=open(S+'worker.js').read()
w=R(w,"let laz = null, K = null;","let laz = null, K = null, attr = false;")
a=w.index("  // SRP: segments 0..k of a node");b=w.index("  // exact low bits");w=w[:a]+"""  // SRP: segments 0..k of a node; returns the points of the new ones only. What the next segments of the node will need is kept for a while,
  // so nothing has to be decoded twice; if it is gone by then, the node starts again from its first segment
  async srp(m) {
    if (m.gen !== gen) { gen = m.gen; kept.clear(); held = 0; }
    let st = kept.get(m.key); if (st) { kept.delete(m.key); held -= 16 * st.q; if (st.k !== m.from) st = null; }
    const r = st ? K.decode(m.parts.slice(m.from), m.count.slice(m.from), m.nd, 0, st, m.more) : K.decode(m.parts, m.count, m.nd, m.from, null, m.more);
    if (r.state) { r.state.k = m.parts.length; kept.set(m.key, r.state); held += 16 * r.state.q; for (const [k, s] of kept) { if (held <= m.keep) break; kept.delete(k); held -= 16 * s.q; } }
    return { pos: r.pos, rgba: r.rgba, kept: held, again: st ? 0 : m.count.slice(0, m.from).reduce((x, y) => x + y, 0) };
  },
"""+w[b:]
w=R(w,"const jobs = {","const kept = new Map(); let held = 0, gen = -1;\nconst jobs = {")
w=R(w,"{ pos } = K.decode(m.parts, m.count), low","{ pos } = K.decode(m.parts, m.count, m.nd), low")
w=R(w," if (bi >= 0) bi = SRP.mortonOrder(SRP.mortonKeys(pos)).indexOf(bi); // attributes are stored in Morton order","")
w=R(w,"return { angle: best, t: bt, i: bi, q: bq };","return { angle: best, t: bt, i: bi, q: bq, pos };")
a=w.index("  async cold(m) {");b=w.index("};\n// strictly one job");w=w[:a]+"""  // everything else about one point: the style and cold regions of its node
  async cold(m) {
    if (!attr) { K.setAttributeModel(new Uint16Array((await inflate(m.model)).buffer)); attr = true; }
    const A = await SRP.decodeAttributes({ info: m.info }, K, { n: m.n, count: m.count, ...m.nd }, m.pos, m.style, m.cold, inflate), v = (k, f, w) => new DataView(A[k].buffer, A[k].byteOffset + m.i * w, w)[f](0, true), r = A.returns[m.i];
    return { intensity: v('intensity', 'getUint16', 2), cls: A.class[m.i], strip: v('source', 'getUint16', 2), ret: r & 15, rets: r >> 4, angle: v('angle', 'getInt16', 2) * 0.006, gps: v('gps', 'getFloat64', 8) };
  },
"""+w[b:]
open(D+'worker.js','w').write(w)
a=open(S+'app.js').read()
a=R(a,"const w = new Worker('worker.js'); w.busy = 0; w.onmessage = e => { const f","const w = new Worker('worker.js'); w.busy = 0; w.kept = 0; w.onmessage = e => { if (e.data.kept !== undefined) w.kept = e.data.kept; const f")
a=R(a,"  run(m) { return this.on(this.w.reduce((a, b) => b.busy < a.busy ? b : a), m); } }","""  // home: the worker that has seen this node before, unless it is much busier than the others
  run(m, home) { const free = this.w.reduce((a, b) => b.busy < a.busy ? b : a), w = home === undefined ? free : this.w[home % POOL]; return this.on(w.busy > free.busy + 2 ? free : w, m); }
  get kept() { return this.w.reduce((s, w) => s + w.kept, 0); } }""")
a=R(a,"STREAMS = 16; let jid","STREAMS = 16, KEEP = 1e6 / POOL; let jid")
a=R(a,"this.flight = 0; this.est","this.again = 0; this.pool.w.forEach(w => { w.kept = 0; }); this.flight = 0; this.est")
a=R(a,"get mem() { return this.gpu + this.held; }","get mem() { return this.gpu + this.held + this.pool.kept; }")
a=R(a,"n: s.nd.n, count: s.nd.count, from, org: s.nd.org });","n: s.nd.n, count: s.nd.count, nd: { cub: s.nd.cub, ax: s.nd.ax }, from, org: s.nd.org, key: s.k, gen: g, more: k < this.parts(s.nd), keep: KEEP }, this.srp ? s.k : undefined);")
a=R(a,"this.ms += r.ms; s.busy = false;","this.ms += r.ms; this.again += r.again || 0; s.busy = false;")
a=R(a,"n: nd.n, count: nd.count, lb: nd.lb, o:","n: nd.n, count: nd.count, nd: { cub: nd.cub, ax: nd.ax }, lb: nd.lb, o:")
a=R(a,"const [style, cold] = await Promise.all([read(nd.style, nd.styleLen), read(nd.cold, nd.coldLen)]), a = await e.pool.run({ job: 'cold', style, cold, n: nd.n, i: w.r.i, info: H.info });","const [style, cold, model] = await Promise.all([read(nd.style, nd.styleLen), read(nd.cold, nd.coldLen), extra ||= read(H.attrOff, H.attrLen)]), a = await e.pool.run({ job: 'cold', style, cold, model, pos: w.r.pos, n: nd.n, count: nd.count, nd: { cub: nd.cub, ax: nd.ax }, i: w.r.i, info: H.info });")
a=R(a,"17: '橋' }; let picked = null;","17: '橋' }; let picked = null, extra = null;")
# eye-dome lighting: draw into a texture first, then darken edges by the depth of the neighbours
a=R(a,"// ---------- camera: orbit","""// eye-dome lighting (Boucheny, Ribes): pixels that lie behind their neighbours get darker. Needs only the depth image, no normals
let edl, el, fb = null, tc, td; function initEDL() { edl = gl.createProgram(); gl.attachShader(edl, sh(gl.VERTEX_SHADER, `#version 300 es
void main(){ gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.); }`)); gl.attachShader(edl, sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; uniform sampler2D C; uniform highp sampler2D D; uniform vec2 nf; uniform ivec4 box; uniform int step_; out vec4 o;
float far(ivec2 p){ float z=texelFetch(D,clamp(p,box.xy,box.xy+box.zw-1),0).r; return z>=1.?-1.:log2(2.*nf.x*nf.y/(nf.y+nf.x-(2.*z-1.)*(nf.y-nf.x))); }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=texelFetch(C,p,0); float d=far(p); if(d<0.) return; float s=0.; for(int k=0;k<8;k++){ ivec2 q=ivec2(k<3?-1:k<5?0:1, k==0||k==3||k==5?-1:k==1||k==6?0:1)*step_; float e=far(p+q); if(e>=0.) s+=min(max(0.,d-e-.0012),.02); } o.rgb*=exp(-s*11.); }`)); gl.linkProgram(edl); el = {}; for (const u of ['C', 'D', 'nf', 'box', 'step_']) el[u] = gl.getUniformLocation(edl, u); }
function target(w, h) { if (fb && fb.w === w && fb.h === h) return; if (fb) { gl.deleteTexture(tc); gl.deleteTexture(td); gl.deleteFramebuffer(fb); } const tex = (f, a, b) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, f, w, h, 0, a, b, null); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); return t; }; tc = tex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE); td = tex(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT); fb = gl.createFramebuffer(); fb.w = w; fb.h = h; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tc, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, td, 0); }
function light(box, m, dpr) { gl.useProgram(edl); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tc); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, td); gl.uniform1i(el.C, 0); gl.uniform1i(el.D, 1); gl.uniform2f(el.nf, m.n, m.Z); gl.uniform4i(el.box, ...box); gl.uniform1i(el.step_, Math.max(1, Math.round(dpr))); gl.viewport(...box); gl.scissor(...box); gl.disable(gl.DEPTH_TEST); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST); gl.useProgram(prog); }

// ---------- camera: orbit""")
a=R(a,"f, a, focal: f * h / 2 }; }","f, a, n, Z, focal: f * h / 2 }; }")
a=R(a,"gl.clearColor(r, g, b, 1); }","gl.clearColor(r, g, b, 1); initEDL(); }")
a=R(a,"tmode: $('tmode').value }; };","tmode: $('tmode').value, edl: $('edl').value === '1' }; };")
a=R(a,"gl.disable(gl.SCISSOR_TEST); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST); gl.useProgram(prog); let want;","gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.SCISSOR_TEST); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST); gl.useProgram(prog); if (O.edl) target(W, Hh); let want;")
a=R(a,"e.upload(24e6); draw(e, box, m); viewM = m; }","e.upload(24e6); if (O.edl) gl.bindFramebuffer(gl.FRAMEBUFFER, fb); draw(e, box, m); if (O.edl) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); light(box, m, dpr); } viewM = m; }")
a=R(a,"'tmode', 'part', 'fly', 'run'];","'tmode', 'part', 'edl', 'fly', 'run'];")
a=R(a,"$('preset').onchange = e =>","$('edl').onchange = readOptions; $('preset').onchange = e =>")
a=R(a,"const restart = async () => { on = false; readOptions();","const restart = async () => { on = false; KEYS.forEach(k => eng[k]?.reset()); readOptions();")
open(D+'app.js','w').write(a)
h=open(D+'index.html').read()
if 'id="edl"' not in h: h=R(h,'<div><label for="part">','<div><label for="edl">奥行きの陰影</label><select id="edl"><option value="1">つける</option><option value="0">つけない</option></select></div>\n<div><label for="part">');open(D+'index.html','w').write(h)
if 'code' in sys.argv: sys.exit()
shutil.copy('v6/codec.wasm',D+'srp-codec.bin');shutil.copy('demo6.srp',D+'demo-srp.bin');shutil.copy('demo.copc.laz',D+'demo-copc.bin')
for mode,parts in(('plain',2),('meshopt',1)):
    b=open(f'demo.{mode}.bin','rb').read();J=json.load(open(f'demo.{mode}.json'));T=J['tiles'];cut=[0]
    if parts==2: cut.append(next(o for o,l in T if o>=len(b)/2))
    cut.append(len(b));files=[];tiles=[]
    for i in range(len(cut)-1): n=f'tiles-{mode}-{i}.bin';open(D+n,'wb').write(b[cut[i]:cut[i+1]]);files.append(n)
    for o,l in T: p=max(i for i in range(len(cut)-1) if cut[i]<=o);tiles.append([p,o-cut[p],l])
    json.dump({'tilesetBytes':J['tilesetBytes'],'files':files,'sizes':[cut[i+1]-cut[i] for i in range(len(files))],'tiles':tiles},open(D+f'tiles-{mode}.json','w'),separators=(',',':'))
