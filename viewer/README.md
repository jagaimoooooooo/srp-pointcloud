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
| `index.html` | 静岡駅周辺の点群（`shizuoka-08ND8704.srp`、VIRTUAL SHIZUOKA、CC BY 4.0）をSRPだけで。このファイルが無ければ、下の比較になる |
| `?compare` | Autzen Stadiumの点群（PDALの公開サンプル、CC BY 4.0）を、COPC、3D Tiles、SRPで同時に。`npm run bench` と `npm run test:viewer` はこちらを使う |
| `?srp=<ファイル名>` | 同じフォルダーのSRPファイル1つ。隣に `<名前>.json`（`title` と、出典のHTMLの `credit`）を置くと、説明と出典を差し替える |
| `?relay=<id>`、`?file=<id>`、`?open=<id>` | 中継サーバー（`npm run relay`）が配信しているCOPC、`.srp`、LASかLAZ。サーバーの一覧ページから開く |

静岡のファイルはタグ `shizuoka-data-v0.7`、Autzenのファイルはタグ `demo-data-v0.7` のReleasesにあります。

## 開発

| ファイル | 内容 |
| --- | --- |
| `index.html` | 説明、図、計測結果。1ファイルで完結 |
| `app.js` | 3形式共通の読み込みと描画（WebGL2） |
| `worker.js` | 展開。COPCはlaz-perf、3D Tilesはmeshopt、SRPはsrp-codec |
| `format.js`、`srp-codec.bin` | `lib/core/` から作る（直接編集しない）。リポジトリで `npm run build:site` |
| `demo-*.bin`、`tiles-*` | デモの点群。`npm run build:demo` で作り直せる |

`.bin` は、拡張子を選ばず配信できるように付けた名前です。中身は順に、SRP（demo-srp.bin）、COPC（demo-copc.bin）、glbをつないだもの（tiles-*.bin）、WebAssembly（laz-perf.bin、srp-codec.bin）です。

デモデータを作り直したら、`index.html` にある読み取り範囲（`const F`、`edge`）と計測結果（`self.REFERENCE`）も更新します。版0.6のときに使ったスクリプトは `research/v0.6/shots.py` と `fill6.py` です。
