# 引き継ぎ書

2026-12-25時点。最初に `.claude/CLAUDE.md`、次にこのファイルを読む。

## 目的

大きな点群を1ファイルに収め、ビューワーが距離に応じて前から必要な分だけ読める形式SRPを作る。コードと資料はこのリポジトリ（GitHubでは公開）に置き、知り合いと共有・共同編集する。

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

2026-12-25、`npm run setup` で環境を作ってから確かめた。

- デモの点群5つが、`scripts/demo-data.sha256` のSHA-256と一致した
- `npm run test:node`：試験6件と、デモデータ218万点の照合（SRPとCOPCの全レコードが一致、壊れた塊は0）
- `test/roundtrip.py`：全件合格。ただし、1回だけ「layers」の4件が落ちた（3回中1回）。再現していない。`output.md` の「残っている制限」を参照
- `npm run test:viewer`：3形式の表示と点の選択、索引を分割したSRPの表示。エラーなし。手元のChromeを使った
- `npm run build:codec`：`lib/core/codec.wasm` が、コミット済みのものとバイト単位で同じに作り直せた
- `npm start` で `viewer/` が配信され、範囲取得が206で返る
- 公開したPagesでも、点群が範囲取得に206で返る

まだ確かめていないこと：

- `npm run bench`（模擬回線での計測）。版0.6の基準値を、このPCで測り直す必要がある（`docs/metrics.md`）
- 公開したPagesを、日本からとスマホの実機で開いたときの待ち時間

## デモの点群

Gitには入っていない。既定の表示の `shizuoka-center.srp`（静岡市中心部の8図郭、6,218万点）は、公開されているLAZから作る。比較デモの5ファイル（静岡08ND8704）は、GitHub Releasesのタグ `shizuoka-data-v0.9` から取ってくる。

```sh
npm run build:center
gh release download shizuoka-data-v0.9 --dir viewer --pattern '*.bin'
```

`build:center` の結果は、Node.jsの版（zlib）が違うとバイト単位では変わることがある。`scripts/demo-data.sha256` はNode.js 22.24.0の値。版が違うときは、`npm run verify` で点の一致を確かめる。

作り直すときは、元のLAZ（このPCでは `..\srp-data\shizuoka\08ND8704_org.laz`）から：`npm run build:demo -- --source <LAZ>`（比較デモ）。そのあと `python research/v0.7/ranges.py --write --shots`（ページの図と読み取り範囲）。

照合用のSHA-256は `scripts/demo-data.sha256`。`main` にpushすると、`.github/workflows/pages.yml` が、比較デモの点群を取り、`shizuoka-center.srp` を作って（2回目からはキャッシュを使う）、`viewer/` と一緒にGitHub Pagesへ載せる。

## 開発環境

```sh
npm run setup    # npm ci と、.venv に requirements-dev.txt（numpy、lazrs、playwright、ziglang）
```

- Pythonのスクリプトは `scripts/py.mjs` を通して動かす。`.venv` があればそれを、無ければ `python3`、`python`、`py -3` の順に使う。Windowsに `python3` が無くても `npm test` が動く
- ブラウザの試験と計測は、手元のChromeを使う。見つからなければ、環境変数 `CHROME` にパスを入れる
- `gh`（GitHub CLI）は、このPCでは `%LOCALAPPDATA%\Programs\gh-cli\bin\gh.exe` に入れた（管理者権限なし）。ユーザーのPATHに足してある
- 組み替えのときに、Windowsで起きていた不具合を2つ直した。`test/demo.mjs` がデータを見つけられず黙って飛ばしていた件と、`serve.mjs` でトップページが404になる件

## 並行して作業するとき

本人は複数のClaudeセッションで同じリポジトリを進めることがある。コミットの前に必ず `git fetch` して、`origin/main` と `claude/*` ブランチに新しいコミットが無いか見る。あれば先に取り込む。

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

## 静岡への一本化（2026-12-25に決定、ブランチ exp/shizuoka-only で作業中）

本人の指示：「Autzen は無くして静岡全ツッパで」。ページ、計測、試験、配布データからAutzenを外し、静岡08ND8704だけにする。

前提：PR #8（版0.8の草案、ブランチ `exp/v0.8-time`）の上に重ねる。この PR は配布データが版0.7のままなので単独では入れない。一本化の PR を `exp/v0.8-time` に入れてから、PR #8 を main に入れる（公開は1回）。

決めたこと：
- 比較デモ（`?compare`）は残し、静岡で作り直す。COPCは点の形式6〜8しか持てないので、静岡（形式3、色あり）を形式7に移した点群から、SRP、COPC、3D Tilesの3つを同じ八分木で作る。走査角は度から0.006度の単位に丸めて移す（3形式とも同じ点）
- 既定の表示（SRPだけ）は、元のLAZをそのまま変換した `shizuoka-08ND8704.srp` を使い続ける

手順：
1. `scripts/to_format7.py`（新規）：形式2・3のLAS/LAZを、同じ順の形式7（LAS 1.4、無圧縮）にする。`lazrs.decompress_points` で展開。フラグは format 3 の分類バイトの上位3ビット → format 7 の旗の下位3ビット、走査方向とフチ → 旗のbit6、7
2. `scripts/build_demo.py`：入力を「形式7のCOPC」から「形式7のLAS/LAZ」に広げる。COPCの先頭（LAS 1.4ヘッダー375 + COPC info VLR 214 + laszip VLR 100 = 689バイト）を作り直す。今は入力のCOPCの先頭1736バイトを写している（`write_copc` の位置 179、235、247、255、429、643 はそのまま使える）。Nodeのメモリは12000 MB に
3. `viewer/app.js`：`AUTZEN` を静岡の3形式に置き換える。`?compare` と既定の表示の文言、`need`（3D Tilesのファイル名）
4. `viewer/index.html`：「仕組み」の図（`demo-srp.bin` の読み取り範囲。`research/v0.7/ranges.py` で、静岡に合う距離で測り直す）、圧縮の表（今は版0.6、分類済みAutzen 1,065万点の値）、計測の参考値、ページ下のAutzenの出典
5. `bench/viewer.py`、`test/viewer.py`、`test/demo.mjs`：静岡の3形式で。区画を並べる数（今は9区画で1,967万点）は静岡では重いので見直す
6. `docs/metrics.md` の基準値、`docs/benchmarks.md`、README、`.claude/CLAUDE.md`（Releasesのタグと「確認済みの実データ」）
7. Releases は `shizuoka-data-v0.8` 1つに、既定のSRPと比較の3形式を全部置く。`scripts/demo-data.sha256` と `.github/workflows/pages.yml`（`demo-data-*` を取るのをやめる）
8. u-kitazawa さんの開いている PR #5、#6 はAutzenで測っている。一本化の PR の説明に影響を書く

進み具合（2026-12-25 夜）：
- 手順1〜6は済み（コミット済み）。基準値は1区画で測り直した（`docs/metrics.md`、`bench/results/2026-12-25-shizuoka.jsonl`）。9区画は1回2分かかり重いので、`npm run bench` の既定を1区画にした
- 手順7：Releases の `shizuoka-data-v0.8` に6ファイル（約330 MB）を上げた。取り直してSHA-256の一致を確かめた。`scripts/demo-data.sha256` と `pages.yml` もこのタグに直した
- 手順8：PR #9（`exp/shizuoka-only` → `exp/v0.8-time`）の説明に、#5、#6への影響を書いた。#6とは `viewer/app.js` が衝突する
- 次：PR #9 をレビューして `exp/v0.8-time` に入れ、そのあと PR #8 を `main` に入れる。古いタグ `demo-data-v0.7`、`shizuoka-data-v0.7` は、main が新しいタグに移ってから消してよい
- 残り：「点の間隔をそろえて間引く」「必要な細かさで止められる」の図5枚（`viewer/img/ratio`、`even`、`step1〜3`）はAutzenのまま。作ったスクリプト（`research/v0.5/img.py`）は、もう無い一時ファイルに頼っていて、作り直すには書き直しが要る。ページ下の出典は、この図だけに絞って残した
- 比較デモの「重い」設定（25区画）は、静岡では1.91億点になる（Autzenのときは5,464万点）。表示の上限で抑えられるが、GPUのない端末では3 fps程度だった

## 版0.9の草案（2026-12-25）

本人の指示：「抜本的にフォーマットを変更し、パフォーマンスを大幅に向上させたい」。塊を小さくし、色の下位2ビットを後ろに移した。内容は `CHANGELOG.md`、計測は `docs/benchmarks.md`、見送った案は `output.md`。

- `main` に入れる前に、比較デモの5ファイルをReleasesのタグ `shizuoka-data-v0.9` に上げる（本人の許可が要る）。タグが無いとPagesのワークフローが止まる
- 残り：スマホの実機とGitHub Pagesでの計測。リクエスト数の増加を許すかの確認（`docs/metrics.md` の未決）

## 作業の進め方（本人の希望）

- 変更はブランチで PR にし、レビューしてから入れる（u-kitazawa さんの PR の書き方：表で結果、「確認したこと」「劣る点」）

- 返答は日本語
- 手戻りの小さい不明点は実装を進め、大きいものは `output.md` に書き出す
- 本人の方針も鵜呑みにせず、評価してから実装する
- 区切りごとにコミットする。push は毎回確認を取る
