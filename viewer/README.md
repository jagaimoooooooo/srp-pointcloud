# viewer：ビューワーと公式サイト

このフォルダーの中身を、そのまま静的サーバーに置けば動きます（`README.md` は除いてかまいません）。

- 手元で確認：リポジトリで `npm start`（配布用zipでは `node serve.mjs`）を実行し、表示されたURLを開く（Node.js 20.11以上）
- サーバーの条件：HTTPの範囲取得（Range）に対応し、`.bin` を圧縮せずに返すこと
- 範囲取得に対応していると、デモは実際の回線で必要な部分だけを読みます。対応していなければ、全体を読んでから模擬回線で動かします
- HTTP/2以上での配信をおすすめします。SRPはリクエスト数が多いためです

ライセンスは `licenses/` にあります。公開前に、サンプルデータの利用条件を確認してください。

## 表示する点群

| URL | 表示 |
| --- | --- |
| `index.html` | 静岡市中心部の6,218万点（`shizuoka-center.srp`、559 MB、VIRTUAL SHIZUOKA、CC BY 4.0）をSRPだけで。模擬回線は、ファイル全体をメモリに読むので選べない。このファイルが無ければ、下の比較になる |
| `?compare` | このうち静岡駅周辺の763万点（図郭08ND8704を形式7に移したもの）を、COPC、3D Tiles、SRPで同時に。`npm run bench` と `npm run test:viewer` はこちらを使う |
| `?srp=<ファイル名>` | 同じフォルダーのSRPファイル1つ。隣に `<名前>.json`（`title` と、出典のHTMLの `credit`）を置くと、説明と出典を差し替える |
| `cesium/` | 既定の表示と同じ6,218万点を、改造していないCesiumJSで、地理院タイルに重ねて表示する。CesiumJSと `lib/` は `npm run build:cesium` で `cesium/vendor/` に写す（Gitには入れない）。Pagesのワークフローも同じことをする |

SRPだけの表示では、「点の色」で分類の色分けに切り替えられます。分類は強度と同じブロックに入っているので、強度も一緒に読みます。静岡の点群の分類は、確かめた4図郭（08ND7774、7783、8703、8704）では2と6だけで、約8割が6です。

既定の表示の点群は `npm run build:center` で、公開されているLAZから作ります。比較の点群は、タグ `shizuoka-data-v0.8` のReleasesにあります（`gh release download shizuoka-data-v0.8 --dir viewer --pattern '*.bin'`）。

## 開発

| ファイル | 内容 |
| --- | --- |
| `index.html` | 説明、図、計測結果。1ファイルで完結 |
| `app.js` | 3形式共通の読み込みと描画（WebGL2） |
| `worker.js` | 展開。COPCはlaz-perf、3D Tilesはmeshopt、SRPはsrp-codec |
| `format.js`、`srp-codec.bin` | `lib/core/` から作る（直接編集しない）。リポジトリで `npm run build:site` |
| `demo-*.bin`、`tiles-*` | 比較デモの点群。`npm run build:demo -- --source 08ND8704_org.laz` で、静岡の元のLAZから作り直せる |

`.bin` は、拡張子を選ばず配信できるように付けた名前です。中身は順に、SRP（demo-srp.bin）、COPC（demo-copc.bin）、glbをつないだもの（tiles-*.bin）、WebAssembly（laz-perf.bin、srp-codec.bin）です。

デモデータを作り直したら、`index.html` にある読み取り範囲と図（`python research/v0.7/ranges.py --write --shots`）と、計測結果（`self.REFERENCE`、`npm run bench`）も更新します。
