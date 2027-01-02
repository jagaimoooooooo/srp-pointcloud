# viewer：ビューワーと公式サイト

このフォルダーの中身を、そのまま静的サーバーに置けば動きます（`README.md` は除いてかまいません）。`index.html`、`compare.html`、`open.html`、`cesium/` は、先に `npm run build:cesium` で `cesium/vendor/` を作っておきます。`open.html` の変換には `convert/` も要り、`npm run build:wasm` で作ります。どちらもGitには入れず、Pagesのワークフローが自分で作ります。

- 手元で確認：リポジトリで `npm start`（配布用zipでは `node serve.mjs`）を実行し、表示されたURLを開く（Node.js 20.11以上）
- サーバーの条件：HTTPの範囲取得（Range）に対応し、`.bin` を圧縮せずに返すこと
- HTTP/2以上での配信をおすすめします。小さな範囲を並行して読むためです

ライセンスは `licenses/` にあります。公開前に、サンプルデータの利用条件を確認してください。

## 表示する点群

| URL | 表示 |
| --- | --- |
| `index.html` | トップ。最初の画面は `shizuoka-center.srp` の粗い段、しくみの図は `demo-srp.bin` の前の方を、Rangeで読んで描く。計測結果、使い方、制限も載せる |
| `compare.html` | 静岡駅周辺の763万点（図郭08ND8704を形式7に移したもの）を、SRP、3D Tiles、COPCにして、CesiumJSで並べる。回線の速さ、往復の時間、描画の時間、細かさを選び、視点を決めてから点がそろうまでの時間と通信量を比べる |
| `webgl.html` | 形式の詳しい説明と図 |
| `open.html` | 手持ちのLAS、LAZ、COPCを、ブラウザの中でSRPに変換して表示する。SRPはそのまま開く。ファイルは送らない。地図に重ねるときだけ、その場所の地理院タイルを読む |
| `cesium/` | 静岡市中心部の6,218万点を、改造していないCesiumJSで、地理院タイルに重ねて表示する。CesiumJSはソースを変えずに、サイトが使う部分だけを1つにまとめる（`scripts/build_cesium.mjs` の `USED`）。CesiumJSと `lib/` は `npm run build:cesium` で `cesium/vendor/` に写す（Gitには入れない）。Pagesのワークフローも同じことをする |

中心部の点群は `npm run build:center` で、公開されているLAZから作ります。比較の点群は `npm run build:demo` で、同じく公開されているLAZから作ります。

## 開発

| ファイル | 内容 |
| --- | --- |
| `site.css`、`font.css` | 3ページに共通の見た目（`DESIGN.md`）と、文字のFigtree（条文は `OFL.txt`） |
| `top.mjs`、`logic.mjs` | トップの最初の画面と、しくみの図。点の読み取りとWebGLの描画は `points.mjs`。データかWebGLが無いときは、静止画（`img/top.webp`）と文章だけになる。`top.mjs` は、あれば `updated.json`（最終更新）と `srp-tools.zip`（試作ツール）も読む |
| `compare.html`、`line.mjs` | 3形式の比較。部品は `lib/cesium/` と `cesium/demo-tiles.mjs`。`line.mjs` はページの `fetch` を置き換え、どの形式の通信も同じ速さと往復の時間に制限する。ブラウザーのキャッシュは使わない。`?measure=<形式>` は計測用で、通信を制限せず、画面の大きさを固定する |
| `webgl.html` | 形式の詳しい説明。図は `img/` |
| `open.mjs`、`local.mjs` | `open.html` の変換と表示。変換は `convert/`（`lib/rust/wasm/` の写し）、表示は `lib/cesium/`。`local.mjs` には、LASのヘッダーと座標系の読み取り、使うコアの数、ファイルからの範囲読みがある。変換した点群はブラウザの保存領域（OPFS）に置き、次に開いたときに消す |
| `convert/` | WebAssembly版の変換ツールと、その部品のライセンス。`npm run build:wasm` で作る。`rustup target add wasm32-wasip1` と `pip install -r requirements-dev.txt`（ziglang）が要る |
| `img/compare.webp` | トップに載せる、比較の画面の静止画。CPUでの描画にかかる時間が混ざらないように、回線を10倍遅く（0.5 Mbps、往復1,000 ms）して、25秒後の画面を写した（5 Mbps、往復100 msの2.5秒にあたる） |
| `laz-perf.js`、`laz-perf.bin` | COPCの展開（`compare.html` が使う） |
| `demo-*.bin`、`tiles-*` | 比較デモの点群。`npm run build:demo` で作る。手元のLAZを使うなら `-- --source 08ND8704_org.laz` |

`.bin` は、拡張子を選ばず配信できるように付けた名前です。中身は順に、SRP（demo-srp.bin）、COPC（demo-copc.bin）、glbをつないだもの（tiles-*.bin）、WebAssembly（laz-perf.bin）です。

デモデータを作り直したら、`webgl.html` にある読み取り範囲と図も更新します（`node scripts/py.mjs scripts/shots.py --write`）。計測結果を書き換える手順は `bench/README.md` の「基準の値を作り直す」にあります。
