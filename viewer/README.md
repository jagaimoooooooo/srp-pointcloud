# viewer：ビューワーと公式サイト

このフォルダーの中身を、そのまま静的サーバーに置けば動きます（`README.md` は除いてかまいません）。入口の `index.html` と `cesium/` は、先に `npm run build:cesium` で `cesium/vendor/` を作っておきます（Gitには入れない。Pagesのワークフローは自分で作る）。

- 手元で確認：リポジトリで `npm start`（配布用zipでは `node serve.mjs`）を実行し、表示されたURLを開く（Node.js 20.11以上）
- サーバーの条件：HTTPの範囲取得（Range）に対応し、`.bin` を圧縮せずに返すこと
- HTTP/2以上での配信をおすすめします。小さな範囲を並行して読むためです

ライセンスは `licenses/` にあります。公開前に、サンプルデータの利用条件を確認してください。

## 表示する点群

| URL | 表示 |
| --- | --- |
| `index.html` | 静岡駅周辺の763万点（図郭08ND8704を形式7に移したもの）を、COPC、3D Tiles、SRPにして、CesiumJSで並べる。同じ道のりでカメラを動かし、形式ごとの通信量を出す。`cesium/vendor/` が要る（下の `cesium/`） |
| `webgl.html` | 説明、図、計測結果 |
| `cesium/` | 静岡市中心部の6,218万点を、改造していないCesiumJSで、地理院タイルに重ねて表示する。CesiumJSと `lib/` は `npm run build:cesium` で `cesium/vendor/` に写す（Gitには入れない）。Pagesのワークフローも同じことをする |

中心部の点群は `npm run build:center` で、公開されているLAZから作ります。比較の点群は、タグ `shizuoka-data-v0.8.1` のReleasesにあります（`gh release download shizuoka-data-v0.8.1 --dir viewer --pattern '*.bin'`）。

## 開発

| ファイル | 内容 |
| --- | --- |
| `index.html` | 3形式の比較（CesiumJS）。部品は `lib/cesium/` と `cesium/demo-tiles.mjs`。見た目は taste-skill の track の型（`opening.css`、`menu.css`、`menu.js`、文字は Figtree、`font.css` と `OFL.txt`） |
| `webgl.html` | 説明、図、計測結果。`img/` と、あれば `updated.json`（最終更新）と `srp-tools.zip`（試作ツール）を読む |
| `laz-perf.js`、`laz-perf.bin` | COPCの展開（`index.html` が使う） |
| `demo-*.bin`、`tiles-*` | 比較デモの点群。`npm run build:demo -- --source 08ND8704_org.laz` で、静岡の元のLAZから作り直せる |

`.bin` は、拡張子を選ばず配信できるように付けた名前です。中身は順に、SRP（demo-srp.bin）、COPC（demo-copc.bin）、glbをつないだもの（tiles-*.bin）、WebAssembly（laz-perf.bin）です。

デモデータを作り直したら、`webgl.html` にある読み取り範囲と図も更新します（`node scripts/py.mjs scripts/shots.py --write`）。計測結果を書き換える手順は `bench/README.md` の「基準の値を作り直す」にあります。
