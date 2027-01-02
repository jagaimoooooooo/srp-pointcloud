# 作業の決まり

複数人（とそれぞれのClaude）で触るので、流れをそろえる。迷ったらここに戻る。決めた理由は `docs/dev-process.md`。

## 流れ

1. **イシューを立て、担当者を自分にする。** 担当のいるイシューには手を出さない（AI同士で同じ作業をしないため）
2. `develop` から作業ブランチを切る（`git switch -c 名前 origin/develop`）。クラウドの `claude/...` ブランチも、`develop` から始まっているか確かめる
3. コミットする。出す前に `/code-review 強さ --include-nits --include-pre-existing origin/develop...HEAD` を自分で通し（強さと必要なClaude Codeの版は `REVIEW.md` の手順1を参照）、結果をPR本文の「## レビュー」に書く（`REVIEW.md`）。範囲を付けないと、まだ公開していない他の人の変更まで見てしまう
4. `develop` へPRを出す（`gh pr create --base develop`）。本文に `Closes #番号`（一部だけ、またはイシューを追い続けるなら `Refs #番号`）。まだ途中なら Draft。Claude Codeでは、`develop` 以外へのPRは hook が止める（公開と急ぎの修正を除く）
5. `REVIEW.md` の「すぐマージしてよい」に入るなら、出した本人（AIでもよい）が確認なしでマージする。「承認が要る」に触れるなら、もう1人の承認を待ってからマージする。承認は、相手のAIのレビューで出してよい。版上げ、自動化、マージ・push・承認・レビューの手順の決まりは人が承認する（`REVIEW.md` の「承認は相手のAIに任せてよい」）
6. マージしたら作業ブランチを消す（`develop` は消さない）。リモートは GitHub がマージで自動で消す。手元は `git fetch --prune` の後、`git branch --merged origin/develop` に出るものを `git branch -d` で消す。既定のブランチは `develop` なので、`Closes #` のイシューはマージで閉じる。次の作業は新しいブランチで

**公開：** `develop` から `main` へのPRで出す。`main` に入るとPagesに載り、`lib/rust/Cargo.toml` の版が新しければ変換ツールがReleasesに載る。公開のPRは、どの場所を変えていても人が決めてマージする。中身は `develop` の各PRでレビュー済みなので、「## レビュー」は要らない（自動チェックは `develop` からのPRを見ない）。マージの時に「Delete branch」を押さない。

LINEで決めたことは、イシューかPRにも書く。AIはLINEを読めない。

## ブランチ

長く持つのは2本だけ。作業ブランチは短く（数日まで）使う。どちらにも直接pushしない。

| ブランチ | 役目 | 入れ方 |
| --- | --- | --- |
| `develop` | 作業をまとめる場所。公開前に、まとめて確かめる | 作業ブランチからのPR |
| `main` | 公開している版。pushするとPagesに載る（版が新しい変換ツールはReleasesにも） | `develop` からのPRだけ。人が決めてマージする |

`main` を直接直す急ぎの修正は、`hotfix/番号-説明` を `main` から切り、`main` へPRを出す。人がマージし、その後で `main` を `develop` に取り込む。

保護ルール（2026-12-26）：`main` は、削除と強制pushの禁止、PR必須、自動チェック（`record`、`test`）必須、`CODEOWNERS` の承認。`develop` は削除と強制pushの禁止だけ（作業を速くするため、PRとチェックは必須にしない。AIは決まりとして、チェックが緑になってからマージする）。GitHubの既定のブランチは `develop`。

作業ブランチの名前は `種類/番号-短い説明`：

- `feat/12-classify-column`：機能を足す・変える
- `fix/15-time-overflow`：不具合を直す
- `exp/18-nearest-colour`：試すだけ。採用は別のPRで
- `docs/20-team-rules`：文書だけ
- `hotfix/22-broken-page`：公開中の不具合を急いで直す。`main` から切って `main` へ

Claudeのプロジェクトが自動で付ける `claude/...` もそのまま使ってよい。その場合はPR本文でイシューを結ぶ。

## コミット

- 1行目は、何が変わるかを日本語の1文で、「〜する」で終える。例：`時刻の予測があふれないようにする`
- 2行目は空け、3行目から「なぜ」と「測った数字」を書く（必要なときだけ）
- 1コミットに1つの変更。整形だけの変更は混ぜない
- `git add -A` や `git add .` は使わず、ファイルを指定する
- コミットの前に `git fetch` して、切った元（ふつうは `develop`、急ぎの修正なら `main`）の新しい分を取り込む（並行して作業しているため）。急ぎの修正に `develop` を取り込むと、公開前の変更まで `main` に入る
- 生成されるファイル（`lib/core/codec.wasm`）は手で直さない

## PR

- **1つのPRに1つの狙い。** 狙い（例：時刻を縮める、作業の決まりを整える）が同じなら、話題が複数でもまとめてよい。狙いが違えば分ける
- 大きさの目安は、生成物を除いて400行まで。超えるときは分けられないかを先に考え、分けないなら本文に理由を書く
- タイトルはコミットの1行目と同じ書き方
- 本文の型は `.github/pull_request_template.md`（何を・なぜ／確かめたこと／劣る点と決めてほしいこと）
- 形式や速さに関わる数字は `docs/metrics.md` の決まりで測る（3回の中央値、同じ条件で比べる）。採用の基準もそこにある
- `lib/core/codec.c` を変えたら、`npm run build:codec && npm run build:cesium` と `npm test`、`npm run test:cesium` を通す
- 形式が変わるPR（版が上がる）は、マージの前に2人で決める
- マージは「Create a merge commit」。他の人のPRは、本人の了解なしにマージしない・閉じない。直したいときは、そのブランチにコミットを足してよい（本文かコメントに何を直したか書く）

## イシュー

- 作業はイシューから始める。思いつきの案もイシューにしてよい（ラベル `idea`）
- 型は `.github/ISSUE_TEMPLATE/` の3つ：不具合／改良案／作業
- ラベルは「種類」と「場所」を1つずつ付ける（場所は、当てはまるものが無ければ付けない）。`gh` やAPIで立てるとテンプレートのラベルは付かないので、`--label` などで指定する。足りないイシューには、自動でコメントが付く（`.github/workflows/labels.yml`）

| 種類 | 場所 |
| --- | --- |
| `bug` 不具合 | `format` 形式・コーデック |
| `enhancement` 改良 | `converter` 変換ツール |
| `idea` 試す前の案 | `viewer` ビューワー |
| `documentation` 文書 | `bench` 計測 |

- 試して見送った案は、結果を書いてから閉じる（理由は「not planned」）。`docs/tried.md` にも1行残す

## 文書

文書はAIが毎回読むので、膨らませない。

- **いまの状態だけを書く。** 経緯や「前はこうだった」は、コミットとPRとイシューに残す。経緯を書くと決めたファイル（`CHANGELOG.md`、決定と理由の `docs/decisions.md`、決まりの理由の `docs/dev-process.md`、判定を変えた理由の `docs/metrics.md`）だけは別
- **計測の結果は Git に入れない。** `npm run metrics` は、測った回数の中央値の表（`bench/.local/last.md` と `.json`）だけを残す。1回ごとの値は残らず、クラウドの環境では `.local/` ごと消えるので、要る値はPR本文に貼る。採用して基準の値が変わるときだけ、基準の値を書き換える。手順（データの作り直し、測る順番、書き換える場所）は `bench/README.md` の「基準の値を作り直す」。使った値は、出した命令と一緒に全部PR本文に貼る
- 試して見送った案は、`docs/tried.md` に1行（何を、結果、イシュー番号）。詳しくはイシューに書く
- 未決の論点は `output.md` に置き、決まったら `docs/decisions.md` に移す
- 調べたことや作業の記録を、新しい `.md` にしない。イシューのコメントにする。要る `.md` を足すときは、`test/docs.test.mjs` の一覧にも足す（各フォルダーの `README.md` は足さなくてよい）
- 1ファイル16 KB（16,384バイト）まで。超えたら、古い部分をイシューに移すか分ける。記録の `CHANGELOG.md` だけは除く
- 使わなくなった実験コードや生ログは消す。要るときは、消す前のコミットを `git show コミット:パス` の形で書く
- 置き場所、大きさ、生ログ（`.jsonl`、`bench/results/`）は `npm run test:docs`（`npm test` の最後）が確かめ、合わなければ落ちる
- `.claude/CLAUDE.md` は毎回のやり取りに入る。たまにしか要らない手順はここなどに置き、CLAUDE.md には参照だけを書く

## 道具

**taste-skill（デザイン）：** `.claude/settings.json` で、読んだコミット 033b4aa に固定している（Claude Code v2.1.324 以上）。設定だけでは入らないので、各自1回、リポジトリのフォルダーで次を実行する。

1. 前に README どおり自分で入れていたら、先に `claude plugin uninstall taste-skill@taste-skill` と `claude plugin marketplace remove taste-skill` で消す
2. `claude plugin marketplace add "Leonxlnx/taste-skill#033b4aa63209158a6a8dd90c8a20bc2e782efbca" --scope local`（取り寄せ先を同じコミットで登録する。`.claude/settings.local.json` に書かれ、Gitには入らない）
3. `claude plugin install taste-skill@taste-skill --scope project`
4. `claude plugin marketplace list` で、taste-skill の取り寄せ先がこのコミットか確かめる

**caveman、ponytail、yomiyasu（短く、読みやすく）：** caveman（`JuliusBrussee/caveman`）は返答の文を、ponytail（`DietrichGebert/ponytail`）は実装を短くする。短くした日本語が読みにくくならないよう、文書、コミット、PR、イシューは yomiyasu（`nanaism/yomiyasu`、日本語の推敲）で整える。どれも `.claude/settings.json` で読んだコミットに固定している。入れ方は taste-skill と同じ4つの手順で、名前とコミットを次に替える。

| 名前 | 取り寄せ先 | 動くもの |
| --- | --- | --- |
| caveman | `JuliusBrussee/caveman#95227c7c981aa64e97c2398cb3d704e2612fe4b7` | 毎回のフック（node） |
| ponytail | `DietrichGebert/ponytail#c01848810e995f356b91dfcf5d1d24fa8c5dda67` | 毎回のフック（node） |
| yomiyasu | `nanaism/yomiyasu#c39bffbcac7461f8d93c4f7c0c379d691ad947bc` | 頼んだときだけ（python） |

ponytail の webhook は設定しない（設定すると、毎回の結果が外に送られる）。ponytail は既定で、トークンと費用の CSV を `~/.config/ponytail/band/` に書く。要らなければプラグインの設定の「Task board」を切る

**Codex（GPT）：** 決まりは同じで、Codexは `AGENTS.md` から読む。初めて開いたときにこのフォルダーを信頼し、`/hooks` で `.codex/hooks.json` の hook を確かめて許可する（許可するまで、レビューの記録が無いPRと、`develop` 以外へのPRが手元で止まらない。`.codex/hooks.json` が変わったら、もう一度許可する。中で動く `pr-gate.mjs` が変わっても聞かれないので、取り込むときに差分を見る）。考える強さの既定が `low` のモデルがあるので、形式や変換ツールの作業は、`/model` で `high` にしてから始める

**定期実行（見張りとレビュー）：** 手順は `.claude/routines/` に置き、各自の claude.ai に定期実行を作る。定期実行はアカウントごとに保存され、リポジトリには入らないので、指示は「リポジトリの `.claude/routines/<名前>.md` に従う」の1行だけにする。モデルと動くできごとは、そのファイルの先頭のとおりに設定する。手順を変えるときは、ファイルを PR で直す。先頭（モデル、動くできごと）は各自の設定にしか効かないので、先頭を変える PR は本文にそう書き、マージの後で各自が定期実行を直す

| ファイル | モデル | 役目 |
| --- | --- | --- |
| `watch.md` | Haiku | イシューのラベル、PR の本文の形、届いたレビューの要点 |
| `review.md` | Opus | レビューを頼まれた PR を、`REVIEW.md` の表の強さで見る |