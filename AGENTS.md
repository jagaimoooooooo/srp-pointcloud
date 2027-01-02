# Codex（GPT）で作業するとき

決まりはClaudeと同じ。ここには、読む順と、Claude Codeの命令の読み替えだけを書く。決まりを変えるときは、元のファイルを直す。

## 最初に読む

作業の前に、次を全文読む。Codexが自動で読むのは、この `AGENTS.md` だけ。

1. `.claude/CLAUDE.md`：守ること、置き場所、変更したらやること
2. `CONTRIBUTING.md`：イシュー、ブランチ、コミット、PR
3. `REVIEW.md`：PRを出す前のレビューと、マージしてよい範囲

画面を触るなら `DESIGN.md`、数字を測るなら `docs/metrics.md` も読む。

## 読み替え

| 決まりに書いてあるもの | Codexでは |
| --- | --- |
| `/code-review 強さ ...` | 下の「レビュー」 |
| 「Opusで回す」 | そのとき一番上のモデルで回す。軽量版（miniなど）ではレビューしない |
| `.claude/settings.json` の hook | `.codex/hooks.json` が同じ `pr-gate.mjs` を動かす。hookが動かなくても、`REVIEW.md` の記録と `--base develop` は守る |
| caveman、ponytail、yomiyasu、taste-skill | 無ければ、返答は短く、実装は要るものだけにし、日本語は読み直して直す。見た目は `DESIGN.md` に合わせる |
| `.claude/routines/` の定期実行 | 動かない。相手のPRは、人に頼まれたときだけ、`.claude/routines/review.md` の手順と印でレビューする |
| 「AI」「Claude」が主語の決まり | Codexにも同じに当てはまる |

コミットやPRに、Claudeの署名（`Co-Authored-By: Claude` など）を付けない。

## レビュー

コミットした後、書いた会話とは別に、読み取り専用で回す。Codex CLI 0.180.0以上を使う（確かめた版。古い版には `--effort` が無いことがある）。強さは `REVIEW.md` の手順1の表のもの（`high` か `medium`）、モデルは一番上のものを入れる。

```sh
codex exec -s read-only -m モデル --effort 強さ "REVIEW.md の観点と指摘の重さに従い、git diff origin/develop...HEAD をレビューする。変更の周りのコードも読む。重要、既存、小さいに分け、省かずに全部、ファイルと行を付けて出す。ファイルは直さない"
```

- サンドボックスの中からは、モデルにつながらないことがある。外で動かす許可を求め、もらえなければ、この命令を人に渡して別の端末で回してもらう。レビューせずに記録を書かない
- `codex review --base` は使わない。上の観点を一緒に渡せない
- 相手のPRは、`develop` にいるまま `git fetch` し、命令の範囲を `origin/develop...origin/PRのブランチ` に、`REVIEW.md` を「`git show origin/develop:REVIEW.md` で読んだもの」に替える。変更の周りのコードも、手元のファイルではなく `git show origin/PRのブランチ:パス` で読むよう、命令に足す（手元にあるのは `develop` の版）。PRのブランチを checkout しない（PRが、自分のレビューの決まりを書き換えられないように）

PR本文の「方法」には、`codex exec -m モデル --effort high（Codex 0.180.0、表の行）` のように書く。
