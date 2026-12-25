import fs from 'fs'; import zlib from 'zlib'; import {MeshoptEncoder as ME, MeshoptDecoder as MD} from 'meshoptimizer';
await ME.ready; await MD.ready;
const J=JSON.parse(fs.readFileSync('nodes.json')); const RL=36; const fd=fs.openSync('nodes.raw');
const sp=new Uint32Array(256);for(let i=0;i<256;i++){let v=0;for(let b=0;b<8;b++)if(i>>b&1)v|=1<<(3*b);sp[i]=v}
export function argsort(q,n){const lo=new Uint32Array(n),hi=new Uint32Array(n);for(let i=0;i<n;i++){const x=q[4*i],y=q[4*i+1],z=q[4*i+2];lo[i]=sp[x&255]|sp[y&255]<<1|sp[z&255]<<2;hi[i]=sp[x>>8]|sp[y>>8]<<1|sp[z>>8]<<2}
 let a=new Uint32Array(n),b=new Uint32Array(n);for(let i=0;i<n;i++)a[i]=i;const c=new Uint32Array(4097);
 for(const[K,s]of[[lo,0],[lo,12],[hi,0],[hi,12]]){c.fill(0);for(let i=0;i<n;i++)c[(K[i]>>>s&4095)+1]++;for(let i=0;i<4096;i++)c[i+1]+=c[i];for(let i=0;i<n;i++){const j=a[i];b[c[K[j]>>>s&4095]++]=j}[a,b]=[b,a]}return a}
const Z=(b,l=9)=>zlib.zstdCompressSync(b,{params:{[zlib.constants.ZSTD_c_compressionLevel]:l}}), D=b=>zlib.deflateRawSync(b,{level:9});
// delta+zigzag+byteplane
function dsh(arr,n,st,comps){const o=new Uint8Array(n*comps.length*2);let p=0;for(const c of comps){let prev=0;for(let i=0;i<n;i++){let d=(arr[st*i+c]-prev)<<16>>16;prev=arr[st*i+c];d=(d<<1)^(d>>15);o[p+i]=d&255;o[p+n+i]=d>>8&255}p+=2*n}return o}
function dsh8(arr,n,st,comps){const o=new Uint8Array(n*comps.length);let p=0;for(const c of comps){let prev=0;for(let i=0;i<n;i++){o[p+i]=arr[st*i+c]-prev;prev=arr[st*i+c]}p+=n}return o}
const R={};const add=(k,v)=>R[k]=(R[k]||0)+v;let N=0,copc=0;const T={};const tm=(k,f)=>{const t=performance.now();const r=f();T[k]=(T[k]||0)+performance.now()-t;return r};
const orders={morton:n=>[[0,1]],prog4:n=>[[0,8],[4,8],[2,4],[1,2]]};
for(const nd of J.nodes){const n=nd.n;if(!n)continue;const buf=Buffer.alloc(n*RL);fs.readSync(fd,buf,0,n*RL,nd.off);const dv=new DataView(buf.buffer,buf.byteOffset);N+=n;copc+=nd.copcLen;
 const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];for(let i=0;i<n;i++)for(let a=0;a<3;a++){const v=dv.getInt32(i*RL+4*a,true);if(v<mn[a])mn[a]=v;if(v>mx[a])mx[a]=v}
 let k=0;const e=Math.max(mx[0]-mn[0],mx[1]-mn[1],mx[2]-mn[2]);while((e>>k)>65535)k++;
 const q=new Uint16Array(4*n);for(let i=0;i<n;i++)for(let a=0;a<3;a++)q[4*i+a]=(dv.getInt32(i*RL+4*a,true)-mn[a])>>k;
 const o=argsort(q,n);
 for(const on in orders){let gs=orders[on](n);
  for(const[s,st]of gs){const m=Math.max(0,Math.ceil((n-s)/st));if(!m)continue;const P=new Uint16Array(4*m),C=new Uint8Array(4*m);for(let i=0;i<m;i++){const j=o[s+i*st];P[4*i]=q[4*j];P[4*i+1]=q[4*j+1];P[4*i+2]=q[4*j+2];C[4*i]=buf[j*RL+31];C[4*i+1]=buf[j*RL+33];C[4*i+2]=buf[j*RL+35];}
   const Pb=new Uint8Array(P.buffer);
   const ds=dsh(P,m,4,[0,1,2]),dc=dsh8(C,m,4,[0,1,2]);
   add(on+' pos shuf+zstd',Z(ds).length);add(on+' pos shuf+deflate',D(ds).length);add(on+' rgb shuf+zstd',Z(dc).length);add(on+' rgb shuf+deflate',D(dc).length);
   const C2=new Uint8Array(4*m);for(let i=0;i<m;i++){const r=C[4*i],g=C[4*i+1],b=C[4*i+2];C2[4*i]=g;C2[4*i+1]=r-g;C2[4*i+2]=b-g}
   const dc2=dsh8(C2,m,4,[0,1,2]);add(on+' rgb(g,r-g,b-g) shuf+zstd',Z(dc2).length);
   for(const v of[0,1]){const ep=ME.encodeVertexBufferLevel?ME.encodeVertexBufferLevel(Pb,m,8,3,v):ME.encodeVertexBuffer(Pb,m,8),ec=ME.encodeVertexBufferLevel?ME.encodeVertexBufferLevel(C2,m,4,3,v):ME.encodeVertexBuffer(C2,m,4);
    add(`${on} pos meshopt${v}`,ep.length);add(`${on} rgb meshopt${v}`,ec.length);const zp=Z(ep),zc=Z(ec);add(`${on} pos meshopt${v}+zstd`,zp.length);add(`${on} rgb meshopt${v}+zstd`,zc.length);add(`${on} pos meshopt${v}+deflate`,D(ep).length);
    const out=new Uint8Array(8*m);tm(`${on} dec meshopt${v} pos+rgb`,()=>{MD.decodeVertexBuffer(out,m,8,ep);MD.decodeVertexBuffer(new Uint8Array(4*m),m,4,ec)});if(v&&Buffer.compare(out,Pb))throw 'bad';}
   }}}
console.log('N',N,'COPC B/pt',(copc/N).toFixed(3));for(const k in R)console.log(k.padEnd(40),(R[k]/N).toFixed(3),'B/pt');for(const k in T)console.log(k,T[k].toFixed(0),'ms',(N/T[k]/1e3).toFixed(0),'Mpt/s');
