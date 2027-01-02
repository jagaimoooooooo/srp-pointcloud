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

静岡駅周辺の763万点（VIRTUAL SHIZUOKA）を同じ八分木で分け、CesiumJSで1形式ずつ、同じ道のりで読みました。模擬5 Mbps・往復100 ms、GPU（RTX 3060 Ti）のあるPCで、3回の中央値です。

| | SRP | 3D Tiles（meshopt） | COPC |
| --- | --- | --- | --- |
| 開いた視点が細部までそろうまで | **2.32秒** | 4.62秒 | 7.23秒 |
| 視点を移してから、そろうまで | **1.23秒** | 2.13秒 | 3.35秒 |
| 通信量 | **3.20 MB** | 8.03 MB | 13.69 MB |

SRPは途中の段を粗い座標で描くので、位置の精度は同じではありません（最後の視点での1軸あたりのずれの上限は、平均0.65画素、最大6.6画素。3軸を合わせた距離は最大で約1.73倍）。全部を精密な座標で描くと、上から2.95秒、2.24秒、4.44 MBです。

SRPの秒数は版0.8のデータで測ったものです。今の版0.10は、別のPC（Mac mini、M5 ProのGPU、5回の中央値、[PR 198のコメント](https://github.com/jagaimoooooooo/srp-pointcloud/pull/198#issuecomment-8259018880)）で、開いた視点がそろうまでの時間が版0.8の2.23秒から1.96秒に減りました。通信量は、3形式ともGPUの無いクラウドの環境で測り直した値です（SRPは版0.10、3回の中央値）。3D TilesとCOPCは、GPUのあるPCで測った値と同じでした。

ファイルの大きさはCOPCとほぼ同じです。静岡駅周辺の比較デモ（重なりを分けない設定、版0.10）では、SRPが7.435、COPCが7.391バイト/点です。既定の設定で変換すると7.720バイト/点になり、元のLAZ（6.33）より22%大きくなります。版0.6で測ったほかの4つのデータでは、COPCより5%小さい場合から10%大きい場合までありました。

**劣る点：** 対応ソフトがない、展開は3D Tilesの方が速い、端末の処理が遅いと開いた視点がそろうまでが3D Tilesより遅い（100 Mbps、画面の処理1/4で1.31秒と0.79秒）。詳しくは [docs/benchmarks.md](docs/benchmarks.md) へ。

## 構成

| 場所 | 内容 |
| --- | --- |
| `format/` | 形式の定義。[仕様書](format/SPEC.md) |
| `lib/` | [共有ライブラリ](lib/README.md)。`core/` は読み書きと圧縮（ブラウザ・Node共用、依存なし）、`rust/` は変換ツール `srp-convert`、`node/` はNode.jsで読む検査と復元、`cesium/` はCesiumJSで表示する部品 |
| `viewer/` | [ビューワー](viewer/README.md)。公式サイトと、COPC・3D Tiles・SRPの比較デモ。そのまま静的サーバーに置ける |
| `examples/` | [使用例](examples/README.md)。CesiumJSでの表示 |
| `test/` | 往復試験、デモデータの照合、ブラウザでの表示確認 |
| `bench/` | 計測ツール |
| `scripts/` | `viewer/` の生成物、デモデータ、配布用zipの作成と、範囲取得に対応した開発サーバー |
| `.claude/` | Claude用の[開発の約束](.claude/CLAUDE.md) |
| `docs/` | 設計書、計測、決まったことと理由、見送った案、開発の進め方を決めた理由 |
| `output.md` | 判断が必要な点と、次の改良案 |
| `CHANGELOG.md` | 版ごとの変更 |

## 開発

```sh
npm run setup                          # npm ci、.venv に requirements-dev.txt（試験、計測、WebAssemblyのビルドに使う）、変換ツール srp-convert（Rust の cargo が要る）
npm run build:demo                     # 比較デモの点群（約280 MB）を、公開されているLAZから作る（1分ほど）
npm run build:center                   # 中心部の点群（502 MB）を、公開されているLAZ 8ファイルから作る（数分）
npm test                               # 全LAS形式の往復試験とデモデータの照合（Windowsでも動く）
npm run build:wasm                     # 手持ちの点群のページ（viewer/open.html）の変換ツール。Rustの wasm32-wasip1 が要る
npm run test:wasm                      # WebAssembly版の変換の往復と、ブラウザでの変換（Chromeと、上と同じRustの追加が必要）
npm run test:viewer                    # ブラウザでサイトの全ページを表示（Chromeが必要）
npm run metrics                        # 変換と、模擬回線での表示の計測
npm run build:codec && npm run build:cesium   # lib/core/codec.c を変えた後
```

`build:demo` と `build:center` の結果は、`srp-convert`（`Cargo.lock`）と Rust の版で決まる（`build:demo` のCOPCは `lazrs` の版でも変わるので、`requirements-dev.txt` で固定）。`scripts/demo-data.sha256` とCIのワークフローは Rust 1.100.1 の値。版が違ってハッシュが合わないときは、sha256 を書き換えず、`npm run verify` で点の一致を確かめる。

## ライセンス

このリポジトリのコードは [MIT License](LICENSE) です。次の同梱物は、それぞれの条件に従います。laz-perf（Apache License 2.0）の条文は `viewer/licenses/` に、`viewer/font.css` に埋め込んだ Figtree（SIL OFL 1.1）の条文は `viewer/OFL.txt` に、CesiumJSの条文は `npm run build:cesium` で作る `viewer/cesium/vendor/cesium/LICENSE.md` にあります。デモの点群は、[VIRTUAL SHIZUOKA 静岡県 3次元点群データ](https://registry.opendata.aws/virtual_shizuoka/)（静岡県、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)）を変換したものです。出典は `viewer/shizuoka-center.json` と `viewer/shizuoka-08ND8704.json` にあります。
