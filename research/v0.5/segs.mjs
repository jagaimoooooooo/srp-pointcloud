// 塊ごとの段構成を書き出す（属性の並び順で）
import fs from 'fs';import {open} from '../tools.mjs';import * as F from '../format.mjs';
const s=await open(process.argv[2]),{h}=s,o=[Buffer.from(new Int32Array([s.nodes.length,0,0,0,0,0,0,0]).buffer)];for(const nd of s.nodes){const {pos}=s.K.decode(nd.seg.map((o,i)=>s.f.subarray(o,o+nd.segLen[i])),nd.count),ord=F.mortonOrder(F.mortonKeys(pos)),sg=new Uint8Array(nd.n);let w=0;nd.count.forEach((c,i)=>{for(let e=w+c;w<e;w++)sg[w]=i});o.push(Buffer.from(new Int32Array([nd.n,nd.lb,nd.count.length,...[0,1,2].map(a=>F.nodeOrigin(h,nd,a)),0,...nd.count]).buffer),Buffer.from(Uint8Array.from(ord,i=>sg[i])))}
fs.writeFileSync(process.argv[3],Buffer.concat(o));
