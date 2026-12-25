// how much does each position plane cost? uses the converted a.vopc (exact coords) and re-encodes candidates
import fs from 'fs'; import zlib from 'zlib'; import {MeshoptDecoder as MD, MeshoptEncoder as ME} from 'meshoptimizer'; import * as F from './proto/format.mjs';
await MD.ready;await ME.ready;const f=fs.readFileSync('a.vopc'),h=F.readHead(f);const R={},add=(k,v)=>R[k]=(R[k]||0)+v;let N=0;
const D=b=>zlib.deflateRawSync(b,{level:9}).length,Z=b=>zlib.zstdCompressSync(b,{params:{[zlib.constants.ZSTD_c_compressionLevel]:9}}).length;
let copcRGB=0;const T={};
for(const t of h.trees)for(const nd of t){if(!nd.n)continue;const c=F.decodeCore(f.subarray(nd.core,nd.core+nd.coreLen),nd.n);N+=nd.n;
 const s=h.rootLog2-nd.d; for(const HB of [10,11,12]){const lb=Math.max(0,s-HB); // display step=2^lb units
  const so=[0,1,2].map(a=>h.root[a]+[nd.x,nd.y,nd.z][a]*2**s);let at=0;
  for(let g=0;g<4;g++){const m=F.groupCount(nd.n,g);if(!m)continue;const P=new Uint16Array(4*m),hi=new Array(3).fill(0).map(()=>new Uint16Array(m));const mort=new Float64Array(m);const low=new Uint8Array(Math.ceil(m*3*lb/8));let bp=0;
   for(let i=0;i<m;i++){for(let a=0;a<3;a++){const v=F.exactCoord(c,at+i,a)-so[a];const q=v>>lb;hi[a][i]=q;if(HB==11)for(let b=0;b<lb;b++,bp++)if(v>>b&1)low[bp>>3]|=1<<(bp&7)}let lo=0,hh=0;for(let b=0;b<6;b++){lo+=((hi[0][i]>>b&1)+(hi[1][i]>>b&1)*2+(hi[2][i]>>b&1)*4)*2**(3*b);hh+=((hi[0][i]>>b+6&1)+(hi[1][i]>>b+6&1)*2+(hi[2][i]>>b+6&1)*4)*2**(3*b)}mort[i]=hh*2**18+lo}
   mort.sort(); add(HB+' low raw bits',Math.ceil(m*3*lb/8)); if(HB==11)add('11 low zstd check',Math.min(Z(low),low.length));
   for(let i=0;i<m;i++){P[4*i]=hi[0][i];P[4*i+1]=hi[1][i];P[4*i+2]=hi[2][i]}
   add(HB+' hi meshopt u16x4',ME.encodeVertexBufferLevel(new Uint8Array(P.buffer),m,8,3,1).length);
   const d=new Uint8Array(m*5);let pv=0;const w=[];for(let i=0;i<m;i++){const x=mort[i]-pv;pv=mort[i];const l=x%2**32;d[i]=l&255;d[m+i]=l>>>8&255;d[2*m+i]=l>>>16&255;d[3*m+i]=l>>>24;d[4*m+i]=x/2**32;w.push(x?Math.floor(Math.log2(x))+1:0)}
   add(HB+' hi morton-delta planes+zstd',Z(d));add(HB+' hi morton-delta planes+deflate',D(d));
   let b=0;for(let i=0;i<m;i+=128){let mx=0;for(let j=i;j<Math.min(m,i+128);j++)mx=Math.max(mx,w[j]);b+=1+mx*16}add(HB+' hi morton-delta FOR128',b);
   // entropy bound of split: Elias-gamma like class (width) entropy + raw mantissa
   const cn=new Float64Array(64);let man=0;for(const v of w){cn[v]++;man+=Math.max(0,v-1)}let H=0;for(const v of cn)if(v)H-=v*Math.log2(v/m);add(HB+' hi morton-delta width-entropy+raw',(H+man)/8);
   at+=m}}}
for(const k in R)console.log(k.padEnd(42),(R[k]/N).toFixed(3));
