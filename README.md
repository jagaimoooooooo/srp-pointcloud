# SRP：ビューワー向けの1ファイル点群形式（.srp）

大きな点群を、分割せずに1つのファイルで配信するための形式です。粗い点を先頭に置き、画面に必要な分だけを前から読みます。座標は丸めず、元のLASへ完全に戻せます。

**状態：版0.6の草案。** 版1.0までに互換性が切れることがあります。原本はLAZかCOPCで残してください。

## 特徴

- **前から粗い順：** 遠景は先頭だけ、近づくと途中まで、至近では精密座標まで読む
- **差分だけ読む：** 点は1つの塊だけに属し、ズームでは足りない段を足し、不要な段を捨てる
- **可逆：** 座標も属性も1ビットも変えない。変わるのは点の並び順だけ
- **描画に使わない属性は後ろ：** GPS時刻などは、点をクリックしたときにだけ読む
- **一定の密度で間引く：** 点の最小間隔を段ごとに決める。密な場所ほど階層が深くなる
- **重なりをならす：** 密度の違う計測を1つにまとめ、主とする点と重なり分を分ける
- **追記できる：** 後から計測を足しても、すでにある点と索引は書き換えない

## 使い方

Node.js 20.11以上が必要です。入力はLAS、LAZ、COPCです。

```sh
npm install
npm run convert -- survey.laz survey.srp                     # 変換
npm run convert -- 2019=old.laz 2024=new.laz city.srp        # 時期ごとのレイヤーにまとめる
npm run append  -- city.srp 2026.laz                         # 後から計測を足す
npm run verify  -- city.srp                                  # 全点を検査
npm run restore -- survey.srp restored.las                   # LASへ戻す
npm run site                                                 # 公式サイトとデモを http://localhost:8080/ で開く
```

オプションは [docs/tools.md](docs/tools.md) にあります。

## 結果

静岡駅周辺の763万点（VIRTUAL SHIZUOKA）を、同じ八分木、同じ描画処理で比べました。GPUのないWindowsのPCと模擬回線で、3回の中央値です。

| 細部までそろうまで | SRP | 3D Tiles（meshopt） | COPC |
| --- | --- | --- | --- |
| 5 Mbps、往復100 ms | **0.78秒**（6.5 MB） | 1.91秒（10.8 MB） | 2.82秒（13.9 MB） |
| 100 Mbps、往復20 ms | **0.13秒**（8.4 MB） | 0.21秒（19.3 MB） | 0.27秒（30.4 MB） |
| 1 Gbps、往復5 ms | **0.09秒**（8.5 MB） | 0.11秒（19.5 MB） | 0.19秒（32.9 MB） |

ファイルの大きさはCOPCとほぼ同じです。4つのデータで、5%小さい場合から10%大きい場合までありました。

**劣る点：** 対応ソフトがない、展開は3D Tilesの方が速い、リクエスト数が多い。詳しくは [docs/benchmarks.md](docs/benchmarks.md) へ。

## 構成

| 場所 | 内容 |
| --- | --- |
| `format/` | 形式の定義。[仕様書](format/SPEC.md) |
| `lib/` | [共有ライブラリ](lib/README.md)。`core/` は読み書きと圧縮（ブラウザ・Node共用、依存なし）、`node/` は変換、追記、検査、復元、`cesium/` はCesiumJSで表示する部品 |
| `viewer/` | [ビューワー](viewer/README.md)。公式サイトと、COPC・3D Tiles・SRPの比較デモ。そのまま静的サーバーに置ける |
| `examples/` | [使用例](examples/README.md)。CesiumJSでの表示 |
| `test/` | 往復試験、デモデータの照合、ブラウザでの表示確認 |
| `bench/` | 計測ツールと結果 |
| `scripts/` | `viewer/` の生成物、デモデータ、配布用zipの作成と、範囲取得に対応した開発サーバー |
| `.claude/` | Claude用の[開発の約束](.claude/CLAUDE.md) |
| `docs/` | 設計書、計測、要件、調べた文献、開発の進め方を決めた理由 |
| `research/` | 採用を決めるまでの実験コード（当時のまま） |
| `output.md` | 判断が必要な点と、次の改良案 |
| `CHANGELOG.md` | 版ごとの変更 |

## 開発

```sh
npm run setup                          # npm ci、.venv に requirements-dev.txt（試験、計測、WebAssemblyのビルドに使う）、変換ツール srp-convert（Rust の cargo が要る）
gh release download shizuoka-data-v0.8.1 --dir viewer --pattern '*.bin'   # 比較デモの点群（約280 MB）
npm run build:center                   # 既定の表示の点群（491 MB）を、公開されているLAZ 8ファイルから作る（数分）
npm test                               # 全LAS形式の往復試験とデモデータの照合（Windowsでも動く）
npm run test:viewer                    # ブラウザで3形式を表示（Chromeが必要）
npm run bench                          # 模擬回線での計測
npm run build:codec && npm run build:site   # lib/core/ を変えた後
```

`build:center` の結果は、`srp-convert`（`Cargo.lock`）と Rust の版で決まる。`scripts/demo-data.sha256` と Pages のワークフローは Rust 1.100.1 の値。版が違ってハッシュが合わないときは、sha256 を書き換えず、`npm run verify` で点の一致を確かめる。

## ライセンス

このリポジトリのコードのライセンスは未定です。同梱しているlaz-perf（Apache License 2.0）とmeshoptimizer（MIT License）の条文は `viewer/licenses/` にあります。デモの点群は、VIRTUAL SHIZUOKA 静岡県 3次元点群データ（静岡県、CC BY 4.0）を変換したものです。出典は `viewer/shizuoka-center.json` と `viewer/shizuoka-08ND8704.json` にあります。
