// request counts for a hybrid order: coarse levels first (level by level), deeper levels grouped by their ancestor at level K
import fs from 'fs';import zlib from 'zlib';import * as F from './proto/format.mjs';
const f=fs.readFileSync('full.srp'),h=F.readHeader(f);F.readDirectory(h,zlib.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const t=h.trees[0];
const cx=(636889-h.offset[0])/h.scale[0],cy=(851528-h.offset[1])/h.scale[1],tau=1.5;
const anc=(n,K)=>{let q=n;while(q.d>K)q=q.parent;return q.id};
function place(K){const it=[];for(const n of t)for(let q=0;q<3;q++)it.push({n,q,key:n.d<=K?[0,n.d,q,n.id]:[1,anc(n,K),n.d,q,n.id],len:n.segLen[q]});it.sort((a,b)=>{for(let i=0;i<5;i++){const d=(a.key[i]??0)-(b.key[i]??0);if(d)return d}return 0});const m=new Map();let p=0;for(const i of it){m.set(i.n.id*4+i.q,p);p+=i.len}return m}
const count=(l,G)=>{l=l.filter(r=>r[1]).sort((a,b)=>a[0]-b[0]);let n=0,e=-1e18,w=0;for(const[o,s]of l){if(o-e>G)n++;else w+=Math.max(0,o-e);e=Math.max(e,o+s)}return[n,w]};
const P={now:place(99),K2:place(2),K3:place(3),K4:place(4)};
for(const W of[1500,750,375,190,60]){const half=W/.3048/.01/2,gsd=W/1920,ids=[];let by=0;for(const n of t){const cell=2**(h.rootLog2-n.d-7)*.01*.3048;if(n.d&&2*cell<=tau*gsd||!n.n)continue;const s=2**(h.rootLog2-n.d),x=h.root[0]+n.x*s,y=h.root[1]+n.y*s;if(!(x<cx+half&&x+s>cx-half&&y<cy+half*.56&&y+s>cy-half*.56))continue;const r=cell/(tau*gsd),last=n.d==0||r>.76?2:r>.62?1:0;for(let q=0;q<=last;q++){ids.push([n.id*4+q,n.segLen[q]]);by+=n.segLen[q]}}
 console.log(`W ${W}m ${(by/1e6).toFixed(1)}MB`,Object.entries(P).map(([k,m])=>{const l=ids.map(([i,s])=>[m.get(i),s]),[a]=count(l,16384),[b,w]=count(l,65536);return `${k}: ${a}req (gap64K ${b}req +${(w/1e6).toFixed(2)}MB)`}).join(' | '))}
