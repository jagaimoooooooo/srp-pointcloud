// A made-up five-storey building, 4.02 million points, for views from inside. usage: node synth.mjs out.las
import fs from 'fs';
let s=1;const R=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296};
const D=250,P=[];
const rect=(o,u,v,skip)=>{const lu=Math.hypot(...u),lv=Math.hypot(...v),n=Math.round(lu*lv*D);for(let i=0;i<n;i++){const a=R(),b=R();if(skip&&skip(a*lu,b*lv))continue;P.push(o[0]+u[0]*a+v[0]*b,o[1]+u[1]*a+v[1]*b,o[2]+u[2]*a+v[2]*b)}};
const W=40,L=30,H=3;
for(let f=0;f<5;f++){const z=f*H,up=[0,0,2.8];rect([0,0,z],[W,0,0],[0,L,0]);rect([0,0,z+2.8],[W,0,0],[0,L,0]);
 const win=(a,b)=>a%5>1.5&&a%5<3.5&&b>1&&b<2.2, door=(a,b)=>a%10>4.5&&a%10<5.5&&b<2.1;
 rect([0,0,z],[W,0,0],up,win);rect([0,L,z],[W,0,0],up,win);rect([0,0,z],[0,L,0],up,win);rect([W,0,z],[0,L,0],up,win);
 rect([0,13.5,z],[W,0,0],up,door);rect([0,16.5,z],[W,0,0],up,door);
 for(let x=10;x<W;x+=10){rect([x,0,z],[0,13.5,0],up);rect([x,16.5,z],[0,13.5,0],up)}
 for(let i=0;i<24;i++){const x=R()*38,y=R()<.5?R()*12:17+R()*12;rect([x,y,z+.7],[1.5,0,0],[0,.8,0]);rect([x,y,z],[1.5,0,0],[0,0,.7])}}
const n=P.length/3,h=Buffer.alloc(227),b=Buffer.alloc(26*n);h.write('LASF');h[24]=1;h[25]=2;h.writeUInt16LE(227,94);h.writeUInt32LE(227,96);h[104]=2;h.writeUInt16LE(26,105);h.writeUInt32LE(n,107);h.writeUInt32LE(n,111);
for(let a=0;a<3;a++){h.writeDoubleLE(.001,131+8*a);h.writeDoubleLE([W,L,15][a],179+16*a)}
for(let i=0;i<n;i++){for(let a=0;a<3;a++)b.writeInt32LE(Math.round(P[3*i+a]*1000),26*i+4*a);b[26*i+14]=9;for(let a=0;a<3;a++)b.writeUInt16LE((120+R()*20|0)*256,26*i+20+2*a)}
fs.writeFileSync(process.argv[2],Buffer.concat([h,b]));console.log(n);
