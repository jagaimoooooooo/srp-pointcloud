# 開発の約束

SRPは、Webビューワー向けの1ファイル点群形式です。経緯は `docs/requirements.md`、仕様は `format/SPEC.md`、未決事項は `output.md` にあります。

## 守ること

- **座標と属性は完全に可逆。** 丸めが必要な入力は、変換を中止する
- **1ファイル。** ズームレベルごとに分けない
- **前から粗い順。** 描画に使わない属性は後ろに置き、必要なときだけ読む
- **間引きは一定の密度。** 1/2、1/4のような割合にしない。密な場所ほど階層を深くする
- **主役はファイル形式。** 形式の改良は広く試し、ビューワーには効果の大きいものだけを入れる
- **比較は公平に。** COPCと3D Tilesも、同じ点、同じ八分木、同じ描画処理で、相手に有利な並びにして測る
- 数値は測ってから書く。条件と、劣る点も一緒に書く
- **改良の良し悪しは `docs/metrics.md` の指標で決める。** 必須条件が1つでも落ちた変更は捨てる

## 進め方

- 回答と文書は日本語。短く書く
- 手戻りの小さい不明点は、仮に決めて実装する。大きいものは `output.md` に、選択肢と仮の選択を書く
- 頼まれた方針もそのまま受け入れず、実データで評価してから実装する。変えた点は `docs/requirements.md` に残す

## 変更したら

| 変えたもの | やること |
| --- | --- |
| `format/codec.c` | `npm run build:codec && npm run build:site`、`npm test` |
| `format/format.mjs` | `npm run build:site`、`npm test` |
| ファイルの並びや符号化 | 上に加えて `npm run build:demo`、`npm run bench`、`format/SPEC.md`、`docs/benchmarks.md`、`CHANGELOG.md`。互換性が切れるなら版を上げる |
| `engine/` | `npm run test:viewer`、幅1280と390で表示を確認 |

- 確認済みの実データ：分類済みのAutzen、元のAutzen、lone-star、ellipsoid（PDALなどの公開サンプル。大きいのでリポジトリには入れていない）
- `format/` と `engine/` のコードは1行が長い書き方。整形だけの変更はしない
- `engine/format.js` と `engine/srp-codec.bin` は生成物。直接編集しない
- デモの点群（約80 MB、5ファイル）はGitに入れない。GitHub Releasesのタグ `demo-data-v0.6` に置き、`gh release download demo-data-v0.6 --dir engine` で取ってくる。作り直したら新しいタグで上げ、`tools/demo-data.sha256` と `.github/workflows/pages.yml` のタグを直す
- `main` にpushすると、`engine/` がGitHub Pagesに載る（`.github/workflows/pages.yml`）。pushは毎回本人に確認する
- サイトの文章と見た目は、AIらしい定型表現を避けるHallmarkの指針に合わせている
