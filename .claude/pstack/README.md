# pstack（取り込み）

Lauren Tanの [pstack](https://github.com/cursor/plugins/tree/main/pstack) を、配布元が用意したClaude Code版から写したものです。MITライセンス（`LICENSE`）。

- 版：0.15.51、`cursor/plugins` のコミット `3f7f415a493a0d5d42c8a178469f0146e8e7f6a1`、`harness/pstack/claude-code/`
- 置き場所：`.claude/skills/`、`.claude/agents/`、`.claude/docs/`。中身は変えていない
- 使い方：`.claude/CLAUDE.md` の「pstack」

## プラグインとして入れない理由

Anthropicのクラウドのセッションは、リポジトリの `.claude/settings.json` に書いたマーケットプレイスを読み込みません。`.claude/skills/` のスキルは読み込みます。

## 外したもの

| 外したもの | 理由 |
| --- | --- |
| `skills/statechart` | 3.2 MBあり、TLA+とLeanの実行環境をダウンロードする。`create-formal-verification-skill` から参照される |
| `skills/make-bot-ui` | Cursor専用の機能が前提。外部のインストーラーを管理者権限で実行する手順がある |
| `docs/guide/images` | 挿絵だけで2.3 MBある |
| `README.md` | `poteto-help` から参照されるが、配布元で読める |

## 更新のしかた

新しいコミットの差分（特にフック、スクリプト、外部への通信）を読んでから写し直し、上の版とコミットを直します。

```bash
git clone https://github.com/cursor/plugins.git /tmp/cursor-plugins
git -C /tmp/cursor-plugins diff 3f7f415a493a0d5d42c8a178469f0146e8e7f6a1 HEAD -- harness/pstack/claude-code
```
