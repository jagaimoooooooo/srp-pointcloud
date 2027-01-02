# ライブラリ

| 場所 | 内容 | 依存 |
| --- | --- | --- |
| `core/` | 形式の読み書き `format.mjs`、圧縮と展開 `codec.c`（`codec.wasm`） | なし。ブラウザでもNodeでも動く |
| `node/` | Node.jsで読む、ファイルを開く `tools.mjs`、検査 `verify.mjs`、復元 `restore.mjs`、出力を書き終えてから名前を付ける `place.mjs`。試験で `srp-convert` の結果と比べる | `core/` とNode.js |
| `rust/` | 変換ツール `srp-convert`（変換、追記、検査、復元。[説明](rust/README.md)）。`npm run build:convert` で作る | Rust、Cコンパイラー、`core/codec.c` |
| `cesium/` | CesiumJSで表示する部品 `srp-cesium.mjs`（[説明](cesium/README.md)） | `core/`。CesiumJSは使う側が渡す |
| `python/` | `srp-convert` を Python から呼ぶ [SDK](python/README.md) | Python 3.9以上、`srp-convert` |

- `core/` から `node/` や `viewer/` を読み込まない。ブラウザで動かなくなるため
- Three.jsなど、ほかの表示先の部品を作るときは、`lib/three/` のように隣へ足し、`core/` だけを使う

ほかのコードからは、`package.json` の `exports` にある名前で読み込みます。

| 名前 | 実体 |
| --- | --- |
| `srp-point-cloud` | `core/format.mjs` |
| `srp-point-cloud/codec.wasm` | `core/codec.wasm` |
| `srp-point-cloud/cesium` | `cesium/srp-cesium.mjs` |
| `srp-point-cloud/node` | `node/tools.mjs` |
