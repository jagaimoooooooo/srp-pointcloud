import fs from 'fs';import zlib from 'zlib';import * as F from './v4/format.mjs';
const f=fs.readFileSync('demo4.srp'),h=F.readHeader(f);F.readDirectory(h,zlib.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const sh=Object.fromEntries(JSON.parse(fs.readFileSync('/tmp/shots.json')).map(r=>[r.name,r.ranges]));const nd=h.trees[0].find(n=>n.d===4&&n.n>9000);
const R={hero:sh.hero,d1:sh.d1,d2:sh.d2,d3:sh.d3,d4:sh.d4,click:[[nd.style,nd.style+nd.styleLen],[nd.cold,nd.cold+nd.coldLen]]};
const ref=process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):null;let s=fs.readFileSync('site/index.html','utf8');s=s.replace('__RANGES__',JSON.stringify(R)).replace('__EDGES__',[h.regions.fine,h.regions.style,h.regions.cold].join(', '));
const line=fs.readFileSync('/tmp/b6.out','utf8').split('\n').find(l=>l.startsWith('5,100 {'));const res=JSON.parse(line.slice(6));s=s.replace('__REF__',JSON.stringify({conditions:'参考値です。9区画の1,967万点、模擬5 Mbps、往復100 ms、3D Tilesはmeshopt圧縮。GPUのないクラウド環境で1回測りました。デモの「1形式ずつ計測する」で、あなたの端末の値に置き換わります。',results:res}));
s=s.replace('遅い回線ほど差が開く','待ち時間と通信量');fs.writeFileSync('site/index.html',s);console.log(JSON.stringify(res),h.fileLen,nd.styleLen+nd.coldLen)
