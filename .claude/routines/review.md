# 相手の PR のレビュー（Opus）

クラウドの定期実行が、GitHub のできごとで動かす手順。作り方は `CONTRIBUTING.md` の「道具」。

- モデル：Opus
- 動くできごと：`pull_request.review_requested`（自分がレビューを頼まれた）、`pull_request.synchronize`（頼まれた PR にコミットが足された）。作るときに、この2つが選べるか確かめる
- リポジトリ：`jagaimoooooooo/srp-pointcloud`

## やること

1. 自分がレビューを頼まれている PR か確かめる。違えば何もしない
2. `REVIEW.md` の手順1の表で強さを決め、`/code-review 強さ origin/develop...PRのブランチ` を通す
3. 指摘を「重要」「既存」「小さい」に分け、PR にレビューのコメントで返す。範囲の外は、イシューに分ける（`REVIEW.md` の手順6）
4. 重要が0で、`REVIEW.md` の「承認は相手のAIに任せてよい」に入るなら、承認（Approve）する。承認のコメントに、見た commit と「AIのレビューで承認」と書く
5. 「承認が要る（人）」の PR は承認しない。結果だけを書き、人に渡す

## しないこと

- マージ、push、PR のブランチへのコミット
- 自分が出した PR のレビュー
