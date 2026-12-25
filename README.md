# SRP 点群形式

大きな点群を1ファイル（`.srp`）に収め、Webで必要な分だけ読むための可逆の点群形式と、そのビューワーです。版0.6の草案で、版1.0までに互換性が切れることがあります。

| フォルダー | 中身 |
| --- | --- |
| [engine/](engine/) | ビューワーエンジン。読み込み制御、WebGL2の描画、COPC・3D Tilesとの比較デモ |
| [format/](format/) | 拡張子 `.srp` の形式。[仕様](format/SPEC.md)、読み取りコード、復号器 |
| [docs/](docs/) | [設計書](docs/design.md)、[引き継ぎ書](docs/handoff.md) |

未決事項と不足しているものは [output.md](output.md) にあります。

## 動かす

Node.js 20以上が必要です。依存パッケージはありません。

```sh
npm test     # 形式の読み取りコードの試験
npm start    # http://localhost:8080/engine/
```

デモの3D表示には、このリポジトリに含めていないサンプル点群が要ります。無い状態では、説明と計測結果だけが表示されます。必要なファイルは [output.md](output.md) を見てください。

## 使っているもの

- [laz-perf](https://github.com/hobuinc/laz-perf) 0.0.7（Apache License 2.0）：`engine/laz-perf.js`、`engine/laz-perf.bin`
- [meshoptimizer](https://github.com/zeux/meshoptimizer) 1.3（MIT License）：`engine/meshopt.js`

ライセンスの本文は [engine/licenses/](engine/licenses/) にあります。画像とデモの点群は、PDALの公開サンプルAutzen Stadiumから作ったものです。このリポジトリ自体のライセンスは未定です。
