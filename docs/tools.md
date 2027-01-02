# SRP 試作ツール（版0.11、仕様は草案）

LAS / LAZ / COPC を `.srp` に変換し、検査、後からの追記、LASへの復元をします。コードは `lib/` にあります。コマンドは、`package.json` のある場所で実行します。

```sh
npm install
npm run build:convert                                     # 変換ツール srp-convert（lib/rust）を作る。Rust の cargo が要る（https://rustup.rs）
npm run convert -- input.laz output.srp                  # 重なりを別レイヤーに分ける
npm run convert -- a.laz,b.laz merged.srp                # 1つの計測として統合
npm run convert -- 2019=old.laz 2024=new.laz city.srp    # 時期ごとのレイヤーにする
npm run append -- city.srp 2026.laz                      # 後から計測を足す
npm run verify -- output.srp                             # 全点を塊ごとのCRC32で検査
npm run restore -- output.srp restored.las               # LASへ戻す
npm run restore -- city.srp 2026.las 2                   # 3つ目の入力だけを戻す（0から数える）
```

どのコマンドも、Rustで書いた `srp-convert` が動きます。作ったものは、Node.jsなしでも使えます。引数は同じです（[使い方](../lib/rust/README.md)）。

```sh
srp-convert input.laz output.srp
srp-convert append city.srp 2026.laz
srp-convert verify city.srp
srp-convert restore city.srp out.las
```

変換のオプション

| 指定 | 内容 |
| --- | --- |
| `--no-overlap` | 重なりを別レイヤーに分けない |
| `--page=1024` | 索引を分割する大きさ（1ページの塊の数）。既定は、その回の変換や追記で作る塊が4,096個を超えると1,024、ほかは4,096 |
| `--box=x0,y0,x1,y1` | 範囲を切り出す |
| `--stats` | 強度、点の元のID、GPS時刻の範囲と、分類、リターン番号ごとの点数を索引に入れる |
| `--dump=dir` | 塊ごとの点レコードを書き出す（デモデータの作成用） |
| `--threads=4` | 使うCPUコアの数。`verify` と `restore` でも使える。指定しなければ自動で、最大8。少ないほどメモリも少なくて済む |

変換中は、出力先と同じフォルダーに一時フォルダー（`output.srp.tmp-…`）を作り、終わると消します。空き容量は、展開した点の約2.5倍が必要です。1億点（1点34バイト）なら約9 GBです。

| ファイル | 内容 |
| --- | --- |
| `lib/core/format.mjs` | ヘッダー、索引、展開、段ごとの点間隔（Nodeとブラウザ共用） |
| `lib/core/codec.c`、`codec.wasm` | 間引き、圧縮、展開。`npm run build:codec` で再ビルド（`pip install ziglang` が必要） |
| `lib/rust/` | 変換ツール `srp-convert`（変換、追記、検査、復元）。全点をメモリに持たず、場所ごとに分けて一時ファイルに置く。追記では、すでにある点と索引は書き換えない |
| `scripts/srp.mjs` | `npm run convert` などから `srp-convert` を呼ぶ |
| `lib/node/verify.mjs`、`restore.mjs`、`tools.mjs` | Node.jsで読む検査と復元。`format.mjs` で読むので、試験で `srp-convert` の結果と比べる |

- 点の並び順は元のファイルと変わります。原本は消さないでください。
- 1回に変換できる入力は256ファイルまでです。それより多いときは、先にまとめるか、残りを `npm run append` で足してください。
- `--box` で切り出したファイルをLASへ戻すと、ヘッダーの点数と範囲は切り出した後の値になります。
- 複数の入力は、点形式が同じで、座標の刻みが整数倍で合う場合だけまとめられます。丸めが必要な組み合わせは中止します。追記では、点形式や刻みが違っていてもかまいません。版0.8〜0.10のファイルに追記すると、足した部分が版0.11になり、版0.10までのビューワーでは開けなくなります。
- 763万点（静岡の図郭08ND8704）の変換は約7秒です（Windows、12スレッドのCPU、1回、2026-12-27）。
- 版0.7以前のファイルは開けません。元のLASから変換し直してください。
