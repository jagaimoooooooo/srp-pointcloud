import re,json,os,shutil
# format.js
f=open('v5/format.mjs').read();names=re.findall(r'^export (?:async )?(?:const|function) (\w+)',f,re.M);m=re.search(r'^export const (MAGIC.*?);',f,re.M).group(1);names+=re.findall(r'(\w+) = ',m);names=sorted(set(names))
open('site/format.js','w').write("// SRP v0.5 draft reader (same code as the converter uses)\nself.SRP = (() => {\n"+re.sub(r'^export ','',f,flags=re.M)+"return { "+', '.join(names)+" };\n})();\n")
# worker
w=open('site_v4/worker.js').read()
def R(s,a,b,n=1):
    assert s.count(a)>=1,a[:90];return s.replace(a,b)
w=R(w,"K.decode(m.parts, m.n, m.cut, m.from)","K.decode(m.parts, m.count, m.from)")
w=R(w,"const l = SRP.decodeFine(m.buf, m.n, m.lb), o = SRP.mortonIndex(m.n, m.cut), low = new Uint32Array(m.n); for (let i = 0; i < m.n; i++) { const q = 3 * o[i];","const l = SRP.decodeFine(m.buf, m.n, m.lb), low = new Uint32Array(m.n); for (let i = 0; i < m.n; i++) { const q = 3 * i;")
w=R(w,"K.decode(m.parts, n, m.cut), low","K.decode(m.parts, m.count), low");w=R(w,"at = SRP.mortonIndex(n, m.cut), k","k")
w=R(w,"{ const i = at[j], q = [0, 1, 2]","{ const q = [0, 1, 2]");w=R(w,"low[3 * i + a]), x","low[3 * j + a]), x");w=R(w,"bi = i; bt","bi = j; bt")
w=R(w,"return { angle: best, t: bt, i: bi, q: bq };","if (bi >= 0) bi = SRP.mortonOrder(SRP.mortonKeys(pos)).indexOf(bi); // attributes are stored in Morton order\n    return { angle: best, t: bt, i: bi, q: bq };")
open('site/worker.js','w').write(w)
a=open('site_v4/app.js').read()
a=R(a,"  get cut() { return this.key === 'srp' ? H.cut : null; }\n  get steps() { return this.cut ? this.cut.length : 1; }\n  count(nd, i) { return this.cut ? SRP.segCount(nd.n, this.cut[i]) : nd.n; }",
"""  get srp() { return this.key === 'srp'; }
  parts(nd) { return this.srp ? nd.seg.length : 1; }
  count(nd, i) { return this.srp ? nd.count[i] : nd.n; }
  // point spacing (metres) that is reached in a node once its first i pieces are there. Two steps make one level of the octree
  reach(nd, i) { return i < this.parts(nd) ? grain(this.srp ? nd.step[i] - 1 : 2 * nd.d - 1) : nd.kids.length ? grain(2 * nd.d + 1) : nd.fill; }""")
a=R(a,"// ---------- one engine per format","const grain = k => SRP.spacing(H, k) / .84 * U;\n\n// ---------- one engine per format")
a=R(a,"this.ask = []; this.up = [];","this.ask = []; this.up = []; this.given = null;")
a=R(a,"const next = i => i < list.length ? this.request(...list[i], () => next(i + 1))","const next = i => i < list.length ? this.request(...list[i], b => { if (this.srp && !this.given) { this.given = b; this.held += b.length; } next(i + 1); })")
i=a.index("    const now = performance.now(), S = this.steps");j=a.index("    // while the view is moving fast")
a=a[:i]+"""    const now = performance.now(), st = this.stamp = (this.stamp || 0) + 1, ask = [], near = []; let sum = 0, target = 0, have = 0, base = 0, baseHave = 0;
    for (const w of want) { const nd = w.nd, S = this.parts(nd), far = w.pr / Math.min(w.r, 64); let k = 1; if (this.srp) while (k < S && (!O.part || this.reach(nd, k) * w.q > 1.07)) k++; let m = 0; for (let i = 0; i < k; i++) m += this.count(nd, i); if (sum + m > O.budget) break; sum += m; if (!this.open.has(w.c)) { if (this.jobs.size < STREAMS) this.head(w.c); }
      let s = this.state.get(w.k); if (!s) this.state.set(w.k, s = { nd, c: w.c, k: w.k, asked: [], got: [], done: 0, drawn: 0, cap: 0, busy: false }); s.stamp = st; s.seen = now; s.need = k; w.s = s;
      for (let i = 0; i < k; i++) { const c = this.count(nd, i), gap = nd.d || i ? this.reach(nd, i) * w.q : 99, there = i < s.done && s.vao; target += c; if (there) have += c; if (gap > 3) { base += c; if (there) baseHave += c; } if (s.asked[i] || !this.open.get(w.c)) continue;
        const [, o, l] = this.where(nd, i); if (this.given && o + l <= this.given.length) { s.asked[i] = 1; s.got[i] = this.given.slice(o, o + l); this.held += l; this.decode(s); } else ask.push({ s, i, gap, pr: Math.min(gap, 64) * far }); }
      if (this.srp && s.done === S && !s.fine && nd.lb && 2 ** nd.lb * U * w.p > 1) near.push(s); }
    // points are drawn as large as the gaps between them, so nothing shows through while finer points are still on their way
    for (let i = want.all.length - 1; i >= 0; i--) { const w = want.all[i], s = w.s?.stamp === st ? w.s : null, own = s && s.vao && s.drawn ? this.reach(w.nd, s.done) : Infinity, v = Math.min(own, w.below || Infinity); if (s) s.size = Math.max(v === Infinity ? 0 : v, w.nd.fill); if (w.up) w.up.below = Math.max(w.up.below || 0, v); w.below = 0; w.s = null; }
    this.want = target; this.shown = have; this.base = base; this.baseHave = baseHave; near.sort((a, b) => a.nd.fine - b.nd.fine); this.near = near;
"""+a[j:]
a=R(a,"n: s.nd.n, cut: this.cut, from,","n: s.nd.n, count: s.nd.count, from,");a=R(a,"if (k === this.steps) {","if (k === this.parts(s.nd)) {")
a=R(a,"n: nd.n, lb: nd.lb, cut: this.cut });","n: nd.n, lb: nd.lb });");a=R(a,"if (s.done === this.steps && s.vao)","if (s.done === this.parts(nd) && s.vao)")
a=R(a,"for (let i = s.need; i < this.steps; i++)","for (let i = s.need; i < this.parts(s.nd); i++)");a=R(a,"s.done < this.steps)","s.done < this.parts(s.nd))")
a=R(a,"Math.min(s.done, e.steps)","Math.min(s.done, e.parts(s.nd))")
a=R(a,"lo_px,8.)","lo_px,20.)")
a=R(a,"m.focal * nd.fill); gl.uniform1f(loc.lo_px, dpr * (s.last === 1 && e.cut ? 2 : s.last === 2 && e.cut && e.steps > 2 ? 1.75 : 1.5));","m.focal * (s.size || nd.fill) * 1.2); gl.uniform1f(loc.lo_px, dpr * 1.5);")
a=R(a,"function select(m) { const out = [];","function select(m) { const out = [], all = [];");a=R(a,"st = [tree]; while (st.length) { const nd = st.pop(), d =","st = [[tree, null]]; while (st.length) { const [nd, up] = st.pop(), d =")
a=R(a,"if (nd.n) out.push({ k: c * 4096 + nd.id, c, nd, p: q, r, pr:","const w = { k: c * 4096 + nd.id, c, nd, up, p: q, q: p / O.tau, r, below: 0, pr:");a=R(a,"Math.max(z, 1))) }); if (r > 1) st.push(...nd.kids); } }","Math.max(z, 1))) }; all.push(w); if (nd.n) out.push(w); if (r > 1) for (const kid of nd.kids) st.push([kid, w]); } } out.all = all;")
a=R(a,"n: nd.n, lb: nd.lb, cut: H.cut, o:","n: nd.n, count: nd.count, lb: nd.lb, o:")
open('site/app.js','w').write(a);assert 'H.cut' not in a and 'this.steps' not in a and 'this.cut' not in a and 'e.cut' not in a and 'e.steps' not in a,[x for x in('H.cut','this.steps','this.cut','e.cut','e.steps') if x in a]
# data
shutil.copy('v5/codec.wasm','site/srp-codec.bin');shutil.copy('demo5.srp','site/demo-srp.bin');shutil.copy('demo.copc.laz','site/demo-copc.bin')
for mode,parts in(('plain',2),('meshopt',1)):
    b=open(f'demo.{mode}.bin','rb').read();J=json.load(open(f'demo.{mode}.json'));T=J['tiles'];cut=[0]
    if parts==2: cut.append(next(o for o,l in T if o>=len(b)/2))
    cut.append(len(b));files=[];tiles=[]
    for i in range(len(cut)-1): n=f'tiles-{mode}-{i}.bin';open('site/'+n,'wb').write(b[cut[i]:cut[i+1]]);files.append(n)
    for o,l in T: p=max(i for i in range(len(cut)-1) if cut[i]<=o);tiles.append([p,o-cut[p],l])
    json.dump({'tilesetBytes':J['tilesetBytes'],'files':files,'sizes':[cut[i+1]-cut[i] for i in range(len(files))],'tiles':tiles},open(f'site/tiles-{mode}.json','w'),separators=(',',':'))
