# 引き継ぎ書

2026-12-25時点。最初に `.claude/CLAUDE.md`、次にこのファイルを読む。

## 目的

大きな点群を1ファイルに収め、ビューワーが距離に応じて前から必要な分だけ読める形式SRPを作る。コードと資料はこの非公開リポジトリに置き、知り合いと共有・共同編集する。

## 経緯

1. 元のチャットで版0.3〜0.6を作った。そのGitリポジトリ（`srp-point-cloud.bundle`）に、ツールのソース、デモの点群、試験、仕様書、履歴が全部入っていた
2. 先に、公開ページの写しだけで `engine/` と `format/` の3構成を作った（GitHubの最初のコミット 8eba704）
3. 2026-12-25、bundleの履歴を土台にして3構成に組み替え直した。8eba704の内容は、`docs/handoff.md`（このファイルの元）と `test/format.test.mjs` だけを取り込んだ。ほかはbundleの方が新しく、正確だった（設計書の図、劣る点の4つ目など）

## 構成

いまの構成は [README.md](../README.md#構成) にある。2026-12-25に、役割ごとに分け直した。古い記録やコミットを読むときの対応は次のとおり。

| いまの場所 | 直前の場所 | bundle |
| --- | --- | --- |
| `format/SPEC.md` | 同じ | `docs/format.md` |
| `lib/core/`（`format.mjs`、`codec.c`、`codec.wasm`、`build.sh`） | `format/` | `src/` |
| `lib/node/`（変換、追記、検査、復元） | `format/` | `src/` |
| `viewer/` | `engine/` | `site/public/` |
| `scripts/` | `scripts/`、`tools/` | `site/`、`tools/` |
| `.claude/CLAUDE.md` | `CLAUDE.md` | |
| `examples/` | なし | |

`viewer/format.js` と `viewer/srp-codec.bin` は生成物。`lib/core/` を直したら `npm run build:site`。

## このPC（Windows）で確かめたこと

- デモの点群5つが、`output.md` に記録されていたSHA-256と一致した
- `node --test test/format.test.mjs`：6件合格
- `node test/demo.mjs`：218万点で、SRPとCOPCの全レコードが一致。壊れた塊は0。デバッグ情報を外した復号器（41,734バイト）で確認した
- `python test/roundtrip.py`：全件合格（点形式0〜10、レイヤー、追記、壊れたファイルの検出）
- `npm start` で `viewer/` が配信され、範囲取得が206で返る

クラウド環境（Linux、GPUなし）で確かめたこと：

- `test/viewer.py`：3形式の表示と点の選択。索引を分割したSRPも、分割しない場合と同じ点数を表示する
- 数千万点以上の実データで索引が分割された場合の表示は、まだ試していない

このPCでまだ確かめていないこと：

- ブラウザでの3D表示と計測（`npm run test:viewer`、`npm run bench`）。Playwright と Chrome の用意が要る
- 復号器のビルド（`npm run build:codec`）。zig が入っていない

## デモの点群

Gitには入っていない。GitHub Releasesのタグ `demo-data-v0.6` から取ってくる。

```sh
gh release download demo-data-v0.6 --dir viewer
```n
照合用のSHA-256は `scripts/demo-data.sha256`。`main` にpushすると、`.github/workflows/pages.yml` が点群を取ってきて、`viewer/` と一緒にGitHub Pagesへ載せる。

## Windowsでの注意

- `package.json` は `python3` を呼ぶが、このPCには `python` しかない。`npm test` の代わりに、`npm run test:node` と `python test/roundtrip.py` を実行する
- 組み替えのときに、Windowsで起きていた不具合を2つ直した。`test/demo.mjs` がデータを見つけられず黙って飛ばしていた件と、`serve.mjs` でトップページが404になる件

## 計測値を引用するときの注意

- 「5 Mbpsで1.14秒」は初回表示の時間ではない。自動飛行の後に視点を5回移し、必要な点の98%がそろうまでの平均
- GPUのない2コアのクラウド環境で、各形式1回だけ測った参考値
- SRPは表示する点が他より少なくなることがあり、COPCだけは全属性を展開している。どちらもSRPに有利に働く可能性がある
- 100 Mbpsでは、全体が見えるまでの差はmeshopt圧縮の3D Tilesと0.02秒しかない

## 次にすること

1. `docs/metrics.md` の評価指標を本人に確かめてもらう
2. 手元で計測できるようにし、版0.6の基準値を測り直す
3. 静岡県の点群から1地区を選び、変換して戻す試験と計測をする（`output.md` の「決まったこと」）
4. 変換器をディスク処理にする（県全体に広げる前に必要）
5. `output.md` の未決事項を決めてもらい、版1.0の仕様を固める

## 作業の進め方（本人の希望）

- 返答は日本語
- 手戻りの小さい不明点は実装を進め、大きいものは `output.md` に書き出す
- 本人の方針も鵜呑みにせず、評価してから実装する
- 区切りごとにコミットする。push は毎回確認を取る
