import fs from 'fs';import * as F from './format.mjs';import zlib from 'zlib';
const TH={3:[.62,.76],5:[.56,.62,.76,.88]};
for(const S of[3,5]){const p=`/tmp/full${S}.srp`;if(!fs.existsSync(p))continue;const f=fs.readFileSync(p),h=F.readHeader(f);F.readDirectory(h,zlib.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const load=n=>{if(n.page){const g=n.page;F.readPage(h,0,n,zlib.inflateRawSync(f.subarray(g.off,g.off+g.len)))}n.kids.forEach(load)};load(h.trees[0][0]);
const cx=(636889-h.offset[0])/h.scale[0],cy=(851528-h.offset[1])/h.scale[1],tau=1.5;let sB=0,sR=0;const out=[];
for(const W of[1500,1300,1100,900,750,640,540,450,375,310,250,190]){const half=W/.3048/.01/2,gsd=W/1920,l=[];for(const n of h.known){const cell=2**(h.rootLog2-n.d-7)*.01*.3048;if(n.d&&2*cell<=tau*gsd||!n.n)continue;const s=2**(h.rootLog2-n.d),x=h.root[0]+n.x*s,y=h.root[1]+n.y*s;if(!(x<cx+half&&x+s>cx-half&&y<cy+half*.56&&y+s>cy-half*.56))continue;const r=cell/(tau*gsd);let k=n.d===0?S:1+TH[S].filter(t=>r>t).length;for(let q=0;q<k;q++)l.push([n.seg[q],n.segLen[q]])}
 l.sort((a,b)=>a[0]-b[0]);let c=0,e=-1e18,by=0;for(const[o,s]of l){if(!s)continue;if(o-e>16384)c++;e=Math.max(e,o+s);by+=s}sB+=by;sR+=c;out.push((by/1e6).toFixed(1)+'/'+c)}
console.log(S+' steps','size',(f.length/1e6).toFixed(1),'MB/requests per view:',out.join(' '),'| mean',(sB/12e6).toFixed(2),'MB',(sR/12).toFixed(0),'req')}
