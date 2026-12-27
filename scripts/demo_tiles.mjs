// 3D Tiles 1.1 content (glb) for the demo, same octree and points as the SRP file. Called by build_demo.py: node demo_tiles.mjs dir
import fs from 'fs';import {MeshoptEncoder as ME} from 'meshoptimizer';await ME.ready;
const dir=process.argv[2]+'/',J=JSON.parse(fs.readFileSync(dir+'nodes.json')),rec=fs.readFileSync(dir+'rec.bin'),RL=36,FT=0.3048;
const pad=(b,c)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,c)]);
const glb=(j,bin)=>{const a=pad(Buffer.from(JSON.stringify(j)),0x20),b=pad(bin,0),h=Buffer.alloc(20);h.write('glTF',0);h.writeUInt32LE(2,4);h.writeUInt32LE(28+a.length+b.length,8);h.writeUInt32LE(a.length,12);h.write('JSON',16);const g=Buffer.alloc(8);g.writeUInt32LE(b.length,0);g.write('BIN\0',4,'latin1');return Buffer.concat([h,a,g,b])};
for(const mode of['plain','meshopt']){const parts=[],tiles=[];let off=0,p=0;
 for(const[l,d,x,y,z,n,m]of J.nodes){const S=2**(J.R-d),o=[x,y,z].map((v,a)=>v*S);let e=null;
  if(n){const col=new Uint8Array(4*n);let G;const rd=(i,a)=>rec.readInt32LE((p+i)*RL+4*a)-J.root[a]-o[a];for(let i=0;i<n;i++)for(let k=0;k<4;k++)col[4*i+k]=k<3?rec[(p+i)*RL+31+2*k]:255;
   const mat=t=>({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,...t}],materials:[{pbrMetallicRoughness:{metallicFactor:0},extensions:{KHR_materials_unlit:{}}}],meshes:[{primitives:[{mode:0,material:0,attributes:{POSITION:0,COLOR_0:1}}]}]});
   const lim=(f)=>{const a=[1e9,1e9,1e9],b=[-1e9,-1e9,-1e9];for(let i=0;i<n;i++)for(let k=0;k<3;k++){const v=f(i,k);if(v<a[k])a[k]=v;if(v>b[k])b[k]=v}return{min:a,max:b}};
   if(mode=='plain'){const P=new Float32Array(3*n);for(let i=0;i<n;i++)for(let a=0;a<3;a++)P[3*i+a]=rd(i,a)*0.01;const L=lim((i,k)=>P[3*i+k]);
    e=glb({...mat({translation:o.map(v=>v*.01)}),extensionsUsed:['KHR_materials_unlit'],accessors:[{bufferView:0,componentType:5126,count:n,type:'VEC3',...L},{bufferView:1,componentType:5121,normalized:true,count:n,type:'VEC4'}],bufferViews:[{buffer:0,byteOffset:0,byteLength:12*n},{buffer:0,byteOffset:12*n,byteLength:4*n}],buffers:[{byteLength:16*n}]},Buffer.concat([Buffer.from(P.buffer),Buffer.from(col.buffer)]))}
   else{const k=Math.max(0,J.R-d-16),P=new Uint16Array(4*n);for(let i=0;i<n;i++)for(let a=0;a<3;a++)P[4*i+a]=rd(i,a)>>k;const L=lim((i,k)=>P[4*i+k]);
    const a=Buffer.from(ME.encodeVertexBuffer(new Uint8Array(P.buffer),n,8)),b=Buffer.from(ME.encodeVertexBuffer(col,n,4)),pa=pad(a,0);
    const X=(o,l,s)=>({EXT_meshopt_compression:{buffer:0,byteOffset:o,byteLength:l,byteStride:s,count:n,mode:'ATTRIBUTES'}});
    e=glb({...mat({translation:o.map(v=>v*.01),scale:[1,1,1].map(()=>0.01*2**k)}),extensionsUsed:['KHR_materials_unlit','KHR_mesh_quantization','EXT_meshopt_compression'],extensionsRequired:['KHR_mesh_quantization','EXT_meshopt_compression'],accessors:[{bufferView:0,componentType:5123,count:n,type:'VEC3',...L},{bufferView:1,componentType:5121,normalized:true,count:n,type:'VEC4'}],bufferViews:[{buffer:1,byteOffset:0,byteLength:8*n,byteStride:8,extensions:X(0,a.length,8)},{buffer:1,byteOffset:8*n,byteLength:4*n,byteStride:4,extensions:X(pa.length,b.length,4)}],buffers:[{byteLength:pa.length+b.length},{byteLength:12*n,extensions:{EXT_meshopt_compression:{fallback:true}}}]},Buffer.concat([pa,b]))}}
  p+=n;tiles.push({d,x,y,z,n,m,off,len:e?e.length:0});if(e){parts.push(e);off+=e.length}}
 // real tileset.json (additive refinement): its size for app.js, and the file itself for CesiumJS (viewer/cesium/, in metres from the root of the octree)
 const by=new Map(tiles.map(t=>[`${t.d}/${t.x}/${t.y}/${t.z}`,t]));const box=t=>{const s=2**(J.R-t.d)*.01/2;return{box:[(2*t.x+1)*s,(2*t.y+1)*s,(2*t.z+1)*s,s,0,0,0,s,0,0,0,s]}};
 const js=t=>{const ch=[];for(let c=0;c<8;c++)if(t.m>>c&1)ch.push(js(by.get(`${t.d+1}/${t.x*2+(c&1)}/${t.y*2+(c>>1&1)}/${t.z*2+(c>>2)}`)));return{boundingVolume:box(t),geometricError:2**(J.R-t.d-7)*.01,refine:'ADD',...(t.len?{content:{uri:`${t.d}/${t.x}_${t.y}_${t.z}.glb`}}:{}),...(ch.length?{children:ch}:{})}};
 const ts=JSON.stringify({asset:{version:'1.1'},geometricError:1e4,root:js(tiles[0])});
 fs.writeFileSync(`${dir}${mode}.bin`,Buffer.concat(parts));fs.writeFileSync(`${dir}${mode}.json`,JSON.stringify({tilesetBytes:ts.length,tiles:tiles.map(t=>[t.off,t.len]),keys:tiles.map(t=>`${t.d}/${t.x}_${t.y}_${t.z}`),origin:J.root.map((v,a)=>v*J.scale[a]+J.offset[a])}));fs.writeFileSync(`${dir}${mode}.tileset.json`,ts);
 console.log(mode,off,'B/pt',(off/J.nodes.reduce((s,n)=>s+n[5],0)).toFixed(2),'files',parts.length,'tileset.json',ts.length)}
