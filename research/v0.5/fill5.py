import json,re,subprocess
J=json.loads(subprocess.run(['node','-e','''
import("/home/claude/vopc/v5/format.mjs").then(F=>{const fs=require("fs"),z=require("zlib"),f=fs.readFileSync("demo5.srp"),h=F.readHeader(f);F.readDirectory(h,z.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const nd=h.trees[0].find(n=>n.d===4&&n.n>12000);console.log(JSON.stringify({len:h.fileLen,edge:[h.regions.fine,h.regions.style,h.regions.cold],w:["core","fine","style","cold"].map((r,i,a)=>(i<3?h.regions[a[i+1]]:h.meta)-h.regions[r]),click:[[nd.style,nd.style+nd.styleLen],[nd.cold,nd.cold+nd.coldLen]]}))})'''],capture_output=True,text=True).stdout)
sh={r['name']:r for r in json.load(open('/tmp/shots.json'))};print(J['len'],J['w'],J['click'])
s=open('site/index.html',encoding='utf8').read()
def R(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:60]);s=s.replace(a,b)
S=[[d,sh[n]['bytes'],sh[n]['points'],n] for n,d in(('d1',2600),('d2',900),('d3',330),('d4',75))];ran={n:sh[n]['ranges'] for n in('hero','d1','d2','d3','d4')};ran['click']=J['click'];js=lambda v:json.dumps(v,separators=(',',':'))
s,n=re.subn(r"const F = \d+, S = .*?, R = \{.*?\}, \$ = i",lambda m:f"const F = {J['len']}, S = {js(S)}, R = {js(ran)}, $ = i",s);assert n==1
s,n=re.subn(r"edge = \[[^\]]*\]",f"edge = {js(J['edge'])}",s);assert n==1
line=next(l for l in open('/tmp/w/ref.out') if l.startswith('5,100 meshopt'));res=json.loads(line[14:])
s,n=re.subn(r"self\.REFERENCE = .*?; \}\n",lambda m:"self.REFERENCE = "+json.dumps({'conditions':'参考値です。9区画の1,967万点、模擬5 Mbps、往復100 ms、3D Tilesはmeshopt圧縮。GPUのないクラウド環境で1回測りました。デモの「1形式ずつ計測する」で、あなたの端末の値に置き換わります。','results':res},ensure_ascii=False)+"; }\n",s);assert n==1
if '版0.4の草案' in s:
    R('版0.4の草案','版0.5の草案');R('<small>184ファイル</small>','<small>216ファイル</small>');R(f'212万点。下の帯は','__H__万点。下の帯は')
    i=s.index('<style>\n#part{') if '<style>\n#part{' in s else s.index('<style>\n#steps{');j=s.index('<style>\n#overlap{')
    s=s[:i]+'''<style>
#even{padding-block:var(--s9) var(--s7)}.lead{margin-top:var(--s4)}.pair,.three{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s4);margin-top:var(--s6)}.three{grid-template-columns:repeat(3,minmax(0,1fr))}.pair img,.three img{width:100%;height:auto;aspect-ratio:1;object-fit:cover;border-radius:4px}.pair img{aspect-ratio:4/3}.pair figcaption,.three figcaption{font-size:16px;color:var(--ink)}.pair b,.three b{font-weight:900;font-size:22px;display:block}
@media(max-width:560px){.pair,.three{gap:var(--s2)}.pair figcaption,.three figcaption{font-size:14px}.pair b,.three b{font-size:17px}}
</style>
<section id="even"><div class="w"><h2>点の間隔をそろえて間引く</h2><p class="lead">同じ段には、決めた間隔より近い点を入れません。割合で減らす方法より点が少なくても、大きな穴ができにくくなります。</p><div class="pair"><figure><img src="img/ratio.webp" alt="割合で減らした点。かたまりと穴がまだらにできている" width="720" height="720" loading="lazy"><figcaption><b>割合で減らす</b>4,228点。以前の版0.4</figcaption></figure><figure><img src="img/even.webp" alt="間隔をそろえて減らした点。均等に並んでいる" width="720" height="720" loading="lazy"><figcaption><b>間隔をそろえる</b>2,350点。今の版0.5</figcaption></figure></div></div></section>
<style>#steps{padding-block:var(--s7) var(--s8)}</style>
<section id="steps"><div class="w"><h2>必要な細かさで止められる</h2><p class="lead">1段進むと、点は最大で約2倍になります。遠くや斜めの地面は早い段で止めます。点が密な場所ほど、深い階層まで段が続きます。</p><div class="three"><figure><img src="img/step1.webp" alt="間隔1.85メートルの段まで読んだ点" width="560" height="560" loading="lazy"><figcaption><b>1.85 m間隔</b>1,567点</figcaption></figure><figure><img src="img/step2.webp" alt="間隔0.93メートルの段まで読んだ点" width="560" height="560" loading="lazy"><figcaption><b>0.93 m間隔</b>5,225点</figcaption></figure><figure><img src="img/step3.webp" alt="間隔0.46メートルの段まで読んだ点" width="560" height="560" loading="lazy"><figcaption><b>0.46 m間隔</b>18,450点</figcaption></figure></div></div></section>
'''+s[j:]
    for a,b in(('1.39倍','1.42倍'),('0.76倍','0.82倍'),('1.88倍','1.78倍'),('1.07倍','1.20倍'),('3.59倍','2.79倍'),('3.17倍','2.50倍')):R(a,b)
    R('同じ218万点を同じ八分木で分け','同じ218万点を、間隔をそろえた同じ八分木で分け')
    R('座標の刻み、塊の一覧、高さの範囲','座標の刻み、塊と段の一覧、高さの範囲');R('位置の上位10ビットと色。階層ごとに3段','位置の上位10ビットと色。粗い段から順に')
    R('LASの点形式0から3と6から8で、変換して復元した結果が元と一致しました。','LASの点形式0から10のすべてで、変換して復元した結果が元と一致しました。')
    R('COPCは81 MB、SRPは89 MBです。重なりを別レイヤーに分けると92 MBになります。','COPCは81 MB、SRPは90 MBです。重なりを別レイヤーに分けると93 MBになります。')
    R('.parts{display:grid;gap:0;grid-template-columns:34fr 18fr 12fr 36fr;','.parts{display:grid;gap:0;grid-template-columns:%s;'%' '.join(f'{round(100*v/J["len"])}fr' for v in J['w']))
s=re.sub(r'(__H__|\d+)万点。下の帯は',f"{round(sh['hero']['points']/1e4)}万点。下の帯は",s)
open('site/index.html','w',encoding='utf8').write(s)
