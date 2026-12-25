# SRP 点群形式

- 最初に `docs/handoff.md` を読む。形式を触るときは `format/SPEC.md`、設計の理由は `docs/design.md`。
- 返答とドキュメントは日本語。
- 手戻りの小さい不明点は実装を進め、大きいものは `output.md` に書き出す。
- 依頼の方針を鵜呑みにせず、評価してから実装する。

## コマンド

- `npm test`：形式の読み取りコードと変換ツールの試験（先に `format/tools` で `npm install`）
- `npm start`：範囲取得に対応した開発サーバー（http://localhost:8080/engine/ ）

## 守ること

- 座標は丸めない。元の整数座標がビット単位で戻ることが、この形式の前提。
- `format/format.js` はページとWorkerの両方が普通のスクリプトとして読む（`self.SRP`）。ESモジュールに変えるなら両方の読み込みも直す。
- 形式を変えたら、版の番号、`format/SPEC.md`、試験を同時に直す。
- `format/format.js` と `format/tools/format.mjs`、`format/srp-codec.bin` と `format/tools/codec.wasm` は同じ中身に保つ（試験で確かめている）。
- 点群は `main` にコミットしない（`.gitignore` 済み）。公開用は `gh-pages` だけに置く（`docs/pages.md`）。
