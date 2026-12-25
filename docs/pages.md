# 公開サイトの更新手順

サイトは `gh-pages` ブランチをGitHub Pagesで配信する。点群は `main` に入れず、`gh-pages` だけに置く。

公開先：https://jagaimoooooooo.github.io/srp-pointcloud/

## デモの点群を作る

いまのデモは、PDALの公開サンプルAutzen（[PDAL/data](https://github.com/PDAL/data)、CC BY 4.0）から約550 m四方、231万点を切り出したもの。

```sh
cd format/tools && npm install
curl -O https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz
node --max-old-space-size=6000 convert.mjs autzen-classified.copc.laz ../../engine/demo-srp.bin \
  --no-overlap --box=636390.75,850309.9,638190.75,852109.9
```

設計書の計測に使った切り出し（219万点）とは範囲が少し違う。計測の参考値や、ページ上部の図の数値は元の切り出しのもの。

## 点群を差し替える

```sh
node scripts/build-site.mjs 別の点群.srp   # site/ ができる
```

`site/` の中身を `gh-pages` ブランチにコミットしてプッシュする。差し替えるときの条件：

- **重なり：** 変換に `--no-overlap` を付ける。ビューワーは最初のレイヤーしか表示しない
- **単位：** 座標系の情報（WKT）にフィートとあればフィート、それ以外はメートルとして扱う
- **大きさ：** GitHubは1ファイル100 MBまで、Pagesはサイト全体で1 GBまで。静岡県全体のような大規模データは載らないので、範囲取得（HTTP 206）に対応したオブジェクトストレージに置く
- **出典：** `engine/index.html` の最下部にある出典とライセンスを、その点群のものに書き換える

COPCと3D Tilesの比較用ファイル（`demo-copc.bin`、`tiles-*.bin`）が `engine/` に無いとき、またはSRPの索引が分割されているとき（標準では1レイヤーの塊が4,096個を超えると分かれる）は、SRPだけを表示する。
