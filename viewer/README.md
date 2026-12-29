# viewer：ビューワーと公式サイト

このフォルダーの中身を、そのまま静的サーバーに置けば動きます（`README.md` は除いてかまいません）。入口の `index.html` と `cesium/` は、先に `npm run build:cesium` で `cesium/vendor/` を作っておきます（Gitには入れない。Pagesのワークフローは自分で作る）。

- 手元で確認：リポジトリで `npm start`（配布用zipでは `node serve.mjs`）を実行し、表示されたURLを開く（Node.js 20.11以上）
- サーバーの条件：HTTPの範囲取得（Range）に対応し、`.bin` を圧縮せずに返すこと
- 範囲取得に対応していると、デモは実際の回線で必要な部分だけを読みます。対応していなければ、全体を読んでから模擬回線で動かします
- HTTP/2以上での配信をおすすめします。SRPはリクエスト数が多いためです

ライセンスは `licenses/` にあります。公開前に、サンプルデータの利用条件を確認してください。

## 表示する点群

| URL | 表示 |
| --- | --- |
| `index.html` | 静岡駅周辺の763万点（図郭08ND8704を形式7に移したもの）を、COPC、3D Tiles、SRPにして、CesiumJSで並べる。同じ道のりでカメラを動かし、形式ごとの通信量を出す。`cesium/vendor/` が要る（下の `cesium/`） |
| `webgl.html` | 説明、図、計測結果。デモは入口と重なるので出さない |
| `webgl.html?srp=shizuoka-center.srp` | 静岡市中心部の6,218万点（`shizuoka-center.srp`、491 MB、VIRTUAL SHIZUOKA、CC BY 4.0）をSRPだけで（WebGL2）。模擬回線は、ファイル全体をメモリに読むので選べない |
| `webgl.html?compare` | `index.html` と同じ763万点を、COPC、3D Tiles、SRPで同時に、ビューワーの WebGL2 で描く。待ち時間も測れる。`npm run bench` と `npm run test:viewer` はこちらを使う |
| `webgl.html?srp=<ファイル名>` | 同じフォルダーのSRPファイル1つ。隣に `<名前>.json`（`title` と、出典のHTMLの `credit`）を置くと、説明と出典を差し替える |
| `cesium/` | 静岡市中心部の6,218万点を、改造していないCesiumJSで、地理院タイルに重ねて表示する。CesiumJSと `lib/` は `npm run build:cesium` で `cesium/vendor/` に写す（Gitには入れない）。Pagesのワークフローも同じことをする |

既定の表示の点群は `npm run build:center` で、公開されているLAZから作ります。比較の点群は、タグ `shizuoka-data-v0.8.1` のReleasesにあります（`gh release download shizuoka-data-v0.8.1 --dir viewer --pattern '*.bin'`）。

## 開発

| ファイル | 内容 |
| --- | --- |
| `index.html` | 3形式の比較（CesiumJS）。部品は `lib/cesium/` と `cesium/demo-tiles.mjs`。見た目は taste-skill の track の型（`opening.css`、`menu.css`、`menu.js`、文字は Figtree、`font.css` と `OFL.txt`） |
| `webgl.html` | 説明、図、計測結果。1ファイルで完結 |
| `app.js` | 3形式共通の読み込みと描画（WebGL2） |
| `worker.js` | 展開。COPCはlaz-perf、3D Tilesはmeshopt、SRPはsrp-codec |
| `format.js`、`srp-codec.bin` | `lib/core/` から作る（直接編集しない）。リポジトリで `npm run build:site` |
| `demo-*.bin`、`tiles-*` | 比較デモの点群。`npm run build:demo -- --source 08ND8704_org.laz` で、静岡の元のLAZから作り直せる |

`.bin` は、拡張子を選ばず配信できるように付けた名前です。中身は順に、SRP（demo-srp.bin）、COPC（demo-copc.bin）、glbをつないだもの（tiles-*.bin）、WebAssembly（laz-perf.bin、srp-codec.bin）です。

デモデータを作り直したら、`webgl.html` にある読み取り範囲と図（`python research/v0.7/ranges.py --write --shots`）と、計測結果（`self.REFERENCE`。測り方と、ほかにそろえる場所は `CONTRIBUTING.md` の「文書」）も更新します。
