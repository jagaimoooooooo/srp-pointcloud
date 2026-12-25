import fs from 'fs';import zlib from 'zlib';import * as F from './proto/format.mjs';
const f=fs.readFileSync('full.srp'),h=F.readHeader(f);F.readDirectory(h,zlib.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const t=h.trees[0];
const cx=(636889-h.offset[0])/h.scale[0],cy=(851528-h.offset[1])/h.scale[1],tau=1.5,GAP=16384;
const ranges=l=>{l=l.filter(r=>r[1]).sort((a,b)=>a[0]-b[0]);let n=0,e=-1e18;for(const[o,s]of l){if(o-e>GAP)n++;e=Math.max(e,o+s)}return n};
// alternative placements of the very same chunks
let p=0;const inter=new Map(),rev=new Map();for(const n of t){inter.set(n,p);p+=n.segLen.reduce((a,b)=>a+b,0)+n.fineLen+n.styleLen+n.coldLen}
p=0;const sh=[...t].map((n,i)=>[Math.imul(i+1,2654435761)>>>0,n]).sort((a,b)=>a[0]-b[0]);for(const[,n]of sh){rev.set(n,p);p+=n.segLen.reduce((a,b)=>a+b,0)}
console.log('file',f.length,'first read',h.firstRead);
for(const W of[1500,750,375,190,60]){const half=W/.3048/.01/2,gsd=W/1920;let a=[],b=[],c=[],d=[],pts=0,ptsAll=0,touched=0,partial=0;
 for(const n of t){const cell=2**(h.rootLog2-n.d-7)*.01*.3048;if(n.d&&2*cell<=tau*gsd||!n.n)continue;const s=2**(h.rootLog2-n.d),x=h.root[0]+n.x*s,y=h.root[1]+n.y*s;if(!(x<cx+half&&x+s>cx-half&&y<cy+half*.56&&y+s>cy-half*.56))continue;
  const r=cell/(tau*gsd),last=n.d==0||r>.76?2:r>.62?1:0;let k=0;touched+=n.n;ptsAll+=n.n;if(last<2)partial+=n.n;const core=n.segLen.reduce((q,v)=>q+v,0);
  for(let q=0;q<3;q++){if(q<=last){a.push([n.seg[q],n.segLen[q]]);pts+=F.segCount(n.n,q);k+=n.segLen[q]}b.push([n.seg[q],n.segLen[q]])}
  c.push([inter.get(n),core+n.fineLen+n.styleLen+n.coldLen]);d.push([rev.get(n),k])}
 const mb=l=>(l.reduce((q,v)=>q+v[1],0)/1e6).toFixed(2);
 console.log(`W ${W}m | SRP ${mb(a)}MB ${ranges(a)}req | whole nodes ${mb(b)}MB ${ranges(b)}req | attributes not separated ${mb(c)}MB ${ranges(c)}req | same bytes, scattered order ${mb(d)}MB ${ranges(d)}req || pts ${(pts/1e6).toFixed(2)}M of ${(ptsAll/1e6).toFixed(2)}M  GPU ${(pts*8/1e6).toFixed(1)}MB worker-now ${(touched*8/1e6).toFixed(1)}MB  others(16B/pt) ${(ptsAll*16/1e6).toFixed(1)}MB  end of last byte ${(100*Math.max(...a.map(v=>v[0]+v[1]))/f.length).toFixed(0)}%`)}
