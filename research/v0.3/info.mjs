import {Copc} from 'copc';
const f=process.argv[2];
const c=await Copc.create(f);
console.log(c.header.pointDataRecordFormat,c.header.pointDataRecordLength,c.header.pointCount,c.header.min,c.header.max,c.header.scale);
console.log(c.info, (c.wkt||'').slice(0,300));
let nodes={},pages=[c.info.rootHierarchyPage],np=0;
while(pages.length){const p=pages.pop();np++;const h=await Copc.loadHierarchyPage(f,p);Object.assign(nodes,h.nodes);pages.push(...Object.values(h.pages))}
const L={};let maxp=0;for(const[k,n]of Object.entries(nodes)){const d=+k.split('-')[0];(L[d]??={n:0,pts:0,b:0});L[d].n++;L[d].pts+=n.pointCount;L[d].b+=n.pointDataLength;maxp=Math.max(maxp,n.pointCount)}
console.table(L);console.log('pages',np,'nodes',Object.keys(nodes).length,'maxp',maxp);
const o=Object.entries(nodes).filter(([,n])=>n.pointCount).sort((a,b)=>a[1].pointDataOffset-b[1].pointDataOffset).map(a=>a[0]);console.log('file order',o.slice(0,20).join(' '),'...',o.slice(-5).join(' '));
