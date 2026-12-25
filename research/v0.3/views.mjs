import fs from 'fs';import zlib from 'zlib';import * as F from './proto/format.mjs';
const f=fs.readFileSync('full.srp'),h=F.readHeader(f);F.readDirectory(h,zlib.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const t=h.trees[0];
const lv=[];for(const n of t){(lv[n.d]??={n:0,pts:0,core:0,fine:0});lv[n.d].n++;lv[n.d].pts+=n.n;lv[n.d].core+=n.coreLen;lv[n.d].fine+=n.fineLen}
console.log(lv.map((l,d)=>`L${d} cell ${(2**(h.rootLog2-d-7)*.01*.3048).toFixed(2)}m nodes ${l.n} pts ${l.pts} core ${(l.core/1e6).toFixed(2)}MB`).join('\n'));
const cx=(636889-h.offset[0])/h.scale[0],cy=(851528-h.offset[1])/h.scale[1];let have=new Set(),maxL=0;
for(const W of[1500,750,375,190,95]){const half=W/.3048/.01/2,gsd=W/1920,out=t.filter(n=>{const s=2**(h.rootLog2-n.d);if(n.d&&2**(h.rootLog2-n.d+1-7)*.01*.3048<=1.5*gsd)return false;const x=h.root[0]+n.x*s,y=h.root[1]+n.y*s;return x<cx+half&&x+s>cx-half&&y<cy+half*.56&&y+s>cy-half*.56});
 const L=Math.max(...out.map(n=>n.d)),all=out.reduce((a,n)=>a+n.coreLen,0),nw=out.filter(n=>!have.has(n)),diff=nw.reduce((a,n)=>a+n.coreLen,0),r=F.coalesce(nw).length;out.forEach(n=>have.add(n));let pre=0;for(let d=0;d<=L;d++)pre+=lv[d].core;
 console.log(`width ${W}m L${L} nodes ${out.length} need ${(all/1e6).toFixed(2)}MB new ${(diff/1e6).toFixed(2)}MB ranges ${r} prefix-only total ${(pre/1e6).toFixed(2)}MB pts ${out.reduce((a,n)=>a+n.n,0)}`)}
