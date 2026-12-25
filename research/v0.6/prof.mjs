import {open} from '../tools.mjs';const s=(await open('/tmp/w/d6.srp'))[0],K=s.K,X=K.X;for(let r=0;r<3;r++){let ta=0,tb=0,tm=0,n=0;const oa=X.decA,ob=X.decB,om=X.mergeKeys;const Y={...X,decA:(...a)=>{const t=performance.now();oa(...a);ta+=performance.now()-t},decB:(...a)=>{const t=performance.now();ob(...a);tb+=performance.now()-t},mergeKeys:(...a)=>{const t=performance.now();om(...a);tm+=performance.now()-t}};
// 直接呼ぶ
for(const nd of s.nodes){n+=nd.n}
globalThis.Y=Y;const T=performance.now();for(const nd of s.nodes)decode(nd);console.log('total',((performance.now()-T)*1e6/n).toFixed(0),'A',(ta*1e6/n).toFixed(0),'B',(tb*1e6/n).toFixed(0),'merge',(tm*1e6/n).toFixed(0));
function decode(nd){const seg=nd.seg.map((o,i)=>s.f.subarray(o,o+nd.segLen[i])),all=nd.n,big=Math.max(...seg.map(p=>p.length)),most=Math.max(...nd.count);let [i,M,M2,g,P,pt,hd,cp,ci,p,c]=K.plan(K.start,big+8,4*all,4*all,4*all+32,4*most,12*all,K.CELLS,12*all+48,4*all,4*most,4*most),q=0;const T=K.start-(426+80)*2048*4;
 seg.forEach((b,k)=>{const m=nd.count[k];K.u8(i,b.length).set(b);const la=b.readUInt32LE(0);Y.decA(nd.cub,q,m,i+4,T0(),M,g,P);Y.decB(nd.cub,nd.ax,q,m,i+4+la,T0(),P,pt,hd,cp,ci,p,c);Y.mergeKeys(q,M,m,P,M2);[M,M2]=[M2,M];q+=m})}
}
function T0(){return Math.ceil((X.__heap_base.value+15&~15)/16)*16+Math.ceil(426*64*2/16)*16}
