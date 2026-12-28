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

## 置き場所

| 足すもの | 場所 |
| --- | --- |
| 形式の仕様 | `format/` |
| 画面の色、書体、余白、部品、文章の決まり（[DESIGN.md形式](https://github.com/google-labs-code/design.md)） | `DESIGN.md` |
| ブラウザでも動く共有コード（依存なし） | `lib/core/`。`lib/node/` や `viewer/` を読み込まない |
| 変換ツール `srp-convert`（変換、追記、検査、復元） | `lib/rust/` |
| Node.jsで読む検査と復元（試験で `srp-convert` と比べる） | `lib/node/` |
| Three.jsなど、表示先ごとの部品 | `lib/<名前>/` |
| `lib/` の使い方の例 | `examples/`。点群は入れない |
| ビルド、配布、デモデータ作り | `scripts/` |

## 進め方

- 回答と文書は日本語。短く書く
- 手戻りの小さい不明点は、仮に決めて実装する。大きいものは `output.md` に、選択肢と仮の選択を書く
- 頼まれた方針もそのまま受け入れず、実データで評価してから実装する。変えた点は `docs/requirements.md` に残す

## 変更したら

| 変えたもの | やること |
| --- | --- |
| `lib/core/codec.c` | `npm run build:codec && npm run build:site`、`npm test` |
| `lib/core/format.mjs` | `npm run build:site`、`npm test` |
| `lib/rust/` | `npm run build:convert`、`npm test`（試験は作った `srp-convert` を使う） |
| ファイルの並びや符号化、変換 | 上に加えて `npm run metrics -- --build`（比較デモを元のLAZから作り直して測る）、`format/SPEC.md`、`CHANGELOG.md`。出力のバイト列が変わったら、データを作り直す（`bench/README.md` の「基準の値を作り直す」。基準の値は、採用して変わるときだけ書き換える）。互換性が切れるなら版を上げる |
| `lib/cesium/`、CesiumJSの版 | `npm run test:cesium`、`npm run build:cesium` のあと `examples/cesium/` と `viewer/cesium/` を幅1280と390で確認 |
| `viewer/` | `npm run test:viewer`、幅1280と390で表示を確認。見た目や文章は `DESIGN.md` に合わせ、決まりを変えたら `DESIGN.md` も直す（`npx -p @google/design.md@0.5.0 designmd lint DESIGN.md` で誤り0） |

- 確認済みの実データ：静岡市中心部の8図郭、6,218万点（VIRTUAL SHIZUOKA、ページの既定の表示）と、そのうちの08ND8704（比較デモと計測）。版0.6までは分類済みのAutzen、元のAutzen、lone-star、ellipsoid（PDALなどの公開サンプル）でも確かめた。どれも大きいのでリポジトリには入れていない
- `lib/` と `viewer/` のコードは1行が長い書き方。整形だけの変更はしない
- `viewer/format.js` と `viewer/srp-codec.bin` は生成物。直接編集しない
- 点群はGitに入れない。既定の表示の `shizuoka-center.srp`（559 MB）は `npm run build:center` で公開LAZから作り、Pagesのワークフローも同じ手順で作る。比較デモの5ファイル（約280 MB）はGitHub Releasesのタグ `shizuoka-data-v0.8.1` に置き、`gh release download shizuoka-data-v0.8.1 --dir viewer --pattern '*.bin'` で取ってくる。どちらかを作り直したら、`scripts/demo-data.sha256`（と、タグを変えたら `.github/workflows/pages.yml`）を直す。Pagesのサイトは全部で1 GBまで（いま約860 MB）
- `main` にpushすると、`viewer/` がGitHub Pagesに載る（`.github/workflows/pages.yml`）。`main` と `develop` へ直接pushしない（`main` は保護ルールでもできない。`develop` は削除と強制pushだけ止めてある）。既定のブランチは `develop`。`develop` から `main` へのPR（公開）は、本人が決めてマージする。作業ブランチのpushは、確認なしでしてよい（強制pushはしない。本人の決定、2026-12-27）。リモートのブランチは、マージで GitHub が自動で消す。手元のブランチは、`git fetch --prune` の後に `git branch --merged origin/develop` に出るものなら、確認なしで `git branch -d` で消してよい（`-D` は使わない。本人の決定、2026-12-27）。ほかのブランチの削除は本人に確認する。PRのマージは `REVIEW.md` の「人の承認なしでマージしてよいか」に従う。「すぐマージしてよい」なら確認なしでマージしてよい（本人の決定、2026-12-26）。「承認が要る」に触れるなら、もう1人の承認を待つ
- ブランチ、コミット、PR、イシューの決まりは `CONTRIBUTING.md`。イシューに担当を付けてから、`develop` から短い作業ブランチを切り、`develop` へPRを出す
- サイトの文章と見た目は、`DESIGN.md` と、AIらしい定型表現を避けるHallmarkの指針に合わせている。デザインには taste-skill（`Leonxlnx/taste-skill`）を使う。`.claude/settings.json` で、読んだコミット 033b4aa に固定している（Claude Code v2.1.324 以上）。設定だけでは入らないので、各自1回、リポジトリのフォルダーで次を実行する。前に README どおり自分で入れていたら、先に `claude plugin uninstall taste-skill@taste-skill` と `claude plugin marketplace remove taste-skill` で消す。次に `claude plugin marketplace add "Leonxlnx/taste-skill#033b4aa63209158a6a8dd90c8a20bc2e782efbca" --scope local`（取り寄せ先を同じコミットで登録する。`.claude/settings.local.json` に書かれ、Gitには入らない）と `claude plugin install taste-skill@taste-skill --scope project`。最後に `claude plugin marketplace list` で、taste-skill の取り寄せ先がこのコミットか確かめる。作業用の `.taste-skill/` はGitに入れない
- 出力とトークンを減らすため、caveman（`JuliusBrussee/caveman`、返答の文を短くする）と ponytail（`DietrichGebert/ponytail`、いちばん短く済む実装を選ぶ）も入れる。`.claude/settings.json` で、読んだコミット（caveman 95227c7、ponytail c018488）に固定している。どちらもフックで node を動かす。読んだのは、caveman の `.claude-plugin/` と `src/hooks/` の3つ、ponytail の `.claude-plugin/` と `hooks/` の全部（`hooks/band/` はツールの呼び出しを見るが、数えるだけで中身は変えない）。外への通信は、ponytail の webhook を設定したときだけ。入れ方は taste-skill と同じで、各自1回、リポジトリのフォルダーで実行する。前に自分で入れていたら、先に `claude plugin uninstall caveman@caveman` と `claude plugin marketplace remove caveman`（ponytail も同じ）で消す。次に `claude plugin marketplace add "JuliusBrussee/caveman#95227c7c981aa64e97c2398cb3d704e2612fe4b7" --scope local` と `claude plugin install caveman@caveman --scope project`、`claude plugin marketplace add "DietrichGebert/ponytail#c01848810e995f356b91dfcf5d1d24fa8c5dda67" --scope local` と `claude plugin install ponytail@ponytail --scope project`。最後に `claude plugin marketplace list` で、2つの取り寄せ先がこのコミットか確かめる。caveman を使っていても、文書、コミット、PR、イシューは日本語の普通の文で書く。ponytail の webhook は設定しない（設定すると、毎回の結果が外に送られる）。ponytail は既定で、毎回のトークンと費用をプロジェクトごとの CSV にして `~/.config/ponytail/band/` に書き、ほかのプロジェクトの記録も読む。要らなければプラグインの設定の「Task board」を切る
