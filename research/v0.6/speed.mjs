import {open} from '../tools.mjs';import {open as open5} from '../../v5/tools.mjs';
const a=(await open('/tmp/w/d6.srp'))[0],b=await open5('/tmp/w/d5.srp');const segs=(s,nd)=>nd.seg.map((o,i)=>s.f.subarray(o,o+nd.segLen[i]));
for(let r=0;r<3;r++){let t=performance.now(),n=0;for(const nd of a.nodes){a.K.decode(segs(a,nd),nd.count,nd);n+=nd.n}const x=performance.now()-t;t=performance.now();for(const nd of b.nodes)b.K.decode(segs(b,nd),nd.count);const y=performance.now()-t;
 // 1段ずつ届く場合: 状態を引き継ぐ / 毎回やり直す
 t=performance.now();for(const nd of a.nodes){let st=null;const S=segs(a,nd);S.forEach((q,i)=>{st=a.K.decode([q],[nd.count[i]],nd,0,st,i<S.length-1).state})}const z=performance.now()-t;t=performance.now();for(const nd of a.nodes){const S=segs(a,nd);S.forEach((q,i)=>a.K.decode(S.slice(0,i+1),nd.count.slice(0,i+1),nd,i))}const w=performance.now()-t;
 console.log(`all at once: v0.6 ${(x*1e6/n).toFixed(0)} ns/pt, v0.5 ${(y*1e6/n).toFixed(0)} ns/pt | step by step: with state ${(z*1e6/n).toFixed(0)}, from scratch ${(w*1e6/n).toFixed(0)}`)}
