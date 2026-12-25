# SRP 点群形式

大きな点群を1ファイル（`.srp`）に収め、Webで必要な分だけ読むための可逆の点群形式と、そのビューワーです。版0.6の草案で、版1.0までに互換性が切れることがあります。

| フォルダー | 中身 |
| --- | --- |
| [engine/](engine/) | ビューワーエンジン。読み込み制御、WebGL2の描画、COPC・3D Tilesとの比較デモ |
| [format/](format/) | 拡張子 `.srp` の形式。[仕様](format/SPEC.md)、読み取りコード、復号器、[変換ツール](format/tools/) |
| [docs/](docs/) | [設計書](docs/design.md)、[引き継ぎ書](docs/handoff.md) |

未決事項と不足しているものは [output.md](output.md) にあります。

## 動かす

Node.js 20以上が必要です。依存パッケージはありません。

```sh
npm test     # 形式の読み取りコードの試験
npm start    # http://localhost:8080/engine/
```

デモの3D表示には `engine/demo-srp.bin` が要ります。大きいので `main` には入れていません。作り方と公開手順は [docs/pages.md](docs/pages.md) にあります。COPCと3D Tilesの比較用ファイルが無ければ、SRPだけを表示します。

## 変換する

```sh
cd format/tools && npm install
node --max-old-space-size=6000 convert.mjs input.laz output.srp   # LAS / LAZ / COPC から
node --max-old-space-size=6000 verify.mjs output.srp              # 検査
node --max-old-space-size=6000 restore.mjs output.srp back.las    # LASへ戻す
```

## 使っているもの

- [laz-perf](https://github.com/hobuinc/laz-perf) 0.0.7（Apache License 2.0）：`engine/laz-perf.js`、`engine/laz-perf.bin`
- [copc](https://www.npmjs.com/package/copc) 0.0.9（MIT License）：変換ツールの入力。`npm install` で入る
- [meshoptimizer](https://github.com/zeux/meshoptimizer) 1.3（MIT License）：`engine/meshopt.js`

ライセンスの本文は [engine/licenses/](engine/licenses/) にあります。画像とデモの点群は、[PDALの公開サンプル](https://github.com/PDAL/data)Autzen Stadium（CC BY 4.0）を加工したものです。このリポジトリ自体のライセンスは未定です。
