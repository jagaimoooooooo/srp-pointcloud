import fs from 'fs';import {open} from '../tools.mjs';import * as F from '../format.mjs';
const s=await open(process.argv[2]),{h}=s,out=[];for(const nd of s.nodes){const {pos,rgba}=s.K.decode(nd.seg.map((o,i)=>s.f.subarray(o,o+nd.segLen[i])),nd.count);let w=0;nd.step.forEach((k,i)=>{for(let e=w+nd.count[i];w<e;w++){const p=pos[w];out.push(...[0,1,2].map(a=>(nd[['x','y','z'][a]]*2**(h.rootLog2-nd.d)+(p>>>10*a&1023)*2**nd.lb)*h.scale[a]*.3048),rgba[4*w],rgba[4*w+1],rgba[4*w+2],k)}})}
fs.writeFileSync(process.argv[3],Buffer.from(new Float32Array(out).buffer));console.log(out.length/7)
