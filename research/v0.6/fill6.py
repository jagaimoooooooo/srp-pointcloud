import json,re,subprocess
J=json.loads(subprocess.run(['node','-e','''
import("/home/claude/vopc/v6/format.mjs").then(F=>{const fs=require("fs"),z=require("zlib"),f=fs.readFileSync("demo6.srp"),h=F.readHeader(f);F.readDirectory(h,z.inflateRawSync(f.subarray(h.dirOff,h.dirOff+h.dirLen)));const nd=h.trees[0].find(n=>n.d===4&&n.n>12000);console.log(JSON.stringify({len:h.fileLen,edge:[h.regions.fine,h.regions.style,h.regions.cold],w:["core","fine","style","cold"].map((r,i,a)=>(i<3?h.regions[a[i+1]]:h.meta)-h.regions[r]),click:[[nd.style,nd.style+nd.styleLen],[nd.cold,nd.cold+nd.coldLen]]}))})'''],capture_output=True,text=True).stdout)
sh={r['name']:r for r in json.load(open('/tmp/shots.json'))};print(J['len'],J['w'],J['click'])
s=open('site/index.html',encoding='utf8').read()
def R(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:60]);s=s.replace(a,b)
S=[[d,sh[n]['bytes'],sh[n]['points'],n] for n,d in(('d1',2600),('d2',900),('d3',330),('d4',75))];ran={n:sh[n]['ranges'] for n in('hero','d1','d2','d3','d4')};ran['click']=J['click'];js=lambda v:json.dumps(v,separators=(',',':'))
s,n=re.subn(r"const F = \d+, S = .*?, R = \{.*?\}, \$ = i",lambda m:f"const F = {J['len']}, S = {js(S)}, R = {js(ran)}, $ = i",s);assert n==1
s,n=re.subn(r"edge = \[[^\]]*\]",f"edge = {js(J['edge'])}",s);assert n==1
line=next(l for l in open('/tmp/w/b6.out') if l.startswith('5,100 meshopt'));res=json.loads(line[14:])
s,n=re.subn(r"self\.REFERENCE = .*?; \}\n",lambda m:"self.REFERENCE = "+json.dumps({'conditions':'参考値です。9区画の1,967万点、模擬5 Mbps、往復100 ms、3D Tilesはmeshopt圧縮。GPUのないクラウド環境で1回測りました。デモの「1形式ずつ計測する」で、あなたの端末の値に置き換わります。','results':res},ensure_ascii=False)+"; }\n",s);assert n==1
if '版0.5の草案' in s:
    R('版0.5の草案','版0.6の草案');R('4,228点。以前の版0.4','4,228点');R('2,350点。今の版0.5','2,350点。SRPの方法')
    R('<style>\n#even{','''<style>
#pack{padding-block:var(--s9) var(--s7)}#pack .two{align-items:end}#pack .sum{margin:0;display:grid;grid-template-columns:repeat(2,auto);justify-content:start;gap:var(--s2) var(--s5);margin-top:var(--s5)}#pack .sum dt{font-size:14px;color:var(--mute);grid-row:1}#pack .sum dd{margin:0;font-weight:900;font-size:clamp(32px,3.6vw,44px);line-height:1.1;white-space:nowrap}#pack .sum small{font-size:15px;font-weight:500}#pack .sum .c{color:var(--mute)}#pack th{white-space:nowrap}
@media(max-width:560px){#pack td,#pack th{font-size:15px;padding-right:var(--s3)}#pack td.n{font-size:19px}}
</style>
<section id="pack"><div class="w two"><div><h2><span>近くの点から</span><span>予測して縮める</span></h2><p>値そのものではなく、予測との差だけを書きます。差は小さいので短く書け、元の値にも正確に戻ります。</p><dl class="sum"><dt>SRP</dt><dd>6.95<small> バイト</small></dd><dt>COPC</dt><dd class="c">7.34<small> バイト</small></dd></dl><figcaption>1点あたり。元のLASは34バイト。同じ1,065万点を同じ分け方で比べた値です。</figcaption></div><div><table><thead><tr><th scope="col">中身</th><th scope="col">縮め方</th><th scope="col">1点あたり</th></tr></thead><tbody><tr><td>位置と色</td><td>近くの3点から高さと色を予測する</td><td class="n">2.81</td></tr><tr><td>精密座標</td><td>丸めず、残りのビットをそのまま置く</td><td class="n">1.61</td></tr><tr><td>強度と分類</td><td>同じ3点から予測する</td><td class="n">0.97</td></tr><tr><td>GPS時刻など</td><td>取得した順に並べ、時刻をレーザー発射の間隔で数える</td><td class="n">1.55</td></tr></tbody></table></div></div></section>
<style>
#even{''')
    R('#even{padding-block:var(--s9) var(--s7)}','#even{padding-block:var(--s7)}')
    R('位置の上位10ビットと色。粗い段から順に','位置の上位10ビットと色。粗い段から順に並び、段の中では近い場所が続く');R('強度、分類、飛行コース番号','点ごとの反射の強さと分類番号');R('元のLASにある残りの属性と拡張属性すべて','コース番号や拡張属性など、残りすべて。取得した順に並ぶ')
    R('<td>検査、LASへの復元</td></tr></tbody>','<td>検査、LASへの復元</td></tr>\n<tr><td>追記した計測</td><td>後から足した計測。同じ構造をもう1組つなげる</td><td>その計測を表示するとき</td></tr></tbody>')
    R('<div><h3>壊れていないか調べる</h3>','<div><h3>後から計測を足す</h3><pre>node append.mjs city.srp 2026.laz</pre><button class="btn" type="button">コピー</button></div>\n<div><h3>壊れていないか調べる</h3>')
    R('時期の違う計測は、レイヤーとして1ファイルに入ります。','時期の違う計測も1ファイルに入ります。追記しても、すでにある点は書き換えません。')
    R('1,065万点の例で、COPCは81 MB、SRPは90 MBです。GPS時刻が細かく記録されたデータでは、COPCより4割以上大きくなることがあります。','大きさはCOPCとほぼ同じです。4つのデータで試すと、5%小さい場合から10%大きい場合までありました。')
    R('<h2>変換、検査、復元</h2>','<h2>変換、追記、復元</h2>')
s=re.sub(r'grid-template-columns:44fr 20fr 14fr 22fr',"grid-template-columns:"+' '.join(f'{round(100*v/J["len"])}fr' for v in J['w']),s)
s=re.sub(r'(__H__|\d+)万点。下の帯は',f"{round(sh['hero']['points']/1e4)}万点。下の帯は",s)
open('site/index.html','w',encoding='utf8').write(s)
