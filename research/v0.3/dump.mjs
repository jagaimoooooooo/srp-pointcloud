// COPC -> raw per-node PDRF7 records + index json, laz-perf decode timing
process.on("uncaughtException",e=>{fs.writeSync(1,"ERR "+String(e&&e.message||e).slice(0,400)+"\n"+String(e.stack).split("\n").slice(-8).map(s=>s.slice(0,160)).join("\n")+"\n");process.exit(1)});
import {Copc} from "copc"; import fs from 'fs'; import {createLazPerf} from 'laz-perf';
const f=process.argv[2]; const c=await Copc.create(f);
let nodes={},pages=[c.info.rootHierarchyPage];
while(pages.length){const h=await Copc.loadHierarchyPage(f,pages.pop());Object.assign(nodes,h.nodes);pages.push(...Object.values(h.pages))}
const lp=undefined; const raw=fs.readFileSync(f); const get=async(a,b)=>raw.subarray(a,b);
const out=fs.openSync('nodes.raw','w'); let off=0,ms=0,idx=[];
for(let pass=0;pass<2;pass++){ms=0;for(const[k,n]of Object.entries(nodes)){ if(!n.pointCount){if(!pass)idx.push({k,n:0});continue}
 const t=performance.now(); const b=await Copc.loadPointDataBuffer(get,c.header,n,lp); ms+=performance.now()-t;
 if(!pass){fs.writeSync(out,b);idx.push({k,n:n.pointCount,off,copcOff:n.pointDataOffset,copcLen:n.pointDataLength});off+=b.length}}
 console.log('laz-perf decode ms',ms.toFixed(0))}
fs.writeFileSync('nodes.json',JSON.stringify({cube:c.info.cube,spacing:c.info.spacing,min:c.header.min,max:c.header.max,scale:c.header.scale,offset:c.header.offset,rl:c.header.pointDataRecordLength,nodes:idx}));
console.log('raw bytes',off);
