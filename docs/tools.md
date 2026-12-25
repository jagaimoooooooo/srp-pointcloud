# SRP 試作ツール（版0.6、仕様は草案）

LAS / LAZ / COPC を `.srp` に変換し、検査、後からの追記、LASへの復元をします。コードは `lib/` にあります。コマンドは、`package.json` のある場所で実行します。

```sh
npm install
npm run convert -- input.laz output.srp                  # 重なりを別レイヤーに分ける
npm run convert -- a.laz,b.laz merged.srp                # 1つの計測として統合
npm run convert -- 2019=old.laz 2024=new.laz city.srp    # 時期ごとのレイヤーにする
npm run append -- city.srp 2026.laz                      # 後から計測を足す
npm run verify -- output.srp                             # 全点を塊ごとのCRC32で検査
npm run restore -- output.srp restored.las               # LASへ戻す
npm run restore -- city.srp 2026.las 2                   # 3つ目の入力だけを戻す（0から数える）
```

変換のオプション

| 指定 | 内容 |
| --- | --- |
| `--no-overlap` | 重なりを別レイヤーに分けない |
| `--page=4096` | 索引を分割する大きさ（1ページの塊の数） |
| `--threads=4` | 使うCPUコアの数。指定しなければ自動で、最大8 |
| `--box=x0,y0,x1,y1` | 範囲を切り出す |
| `--dump=dir` | 塊ごとの点レコードを書き出す（デモデータの作成用） |

| ファイル | 内容 |
| --- | --- |
| `lib/core/format.mjs` | ヘッダー、索引、展開、段ごとの点間隔（Nodeとブラウザ共用） |
| `lib/core/codec.c`、`codec.wasm` | 間引き、圧縮、展開。`npm run build:codec` で再ビルド（`pip install ziglang` が必要） |
| `lib/node/convert.mjs`、`prepare.mjs`、`node-coder.mjs` | 変換。LAZの展開と間引き（`prepare.mjs`）、塊ごとの圧縮（`node-coder.mjs`）は複数のコアで行う |
| `lib/node/append.mjs` | 追記。すでにある点と索引は書き換えない |
| `lib/node/verify.mjs`、`restore.mjs`、`tools.mjs` | 検査と復元 |

- 点の並び順は元のファイルと変わります。原本は消さないでください。
- 1回に変換できる入力は256ファイルまでです。それより多いときは、先にまとめるか、残りを `append.mjs` で足してください。
- `--box` で切り出したファイルをLASへ戻すと、ヘッダーの点数と範囲は切り出した後の値になります。
- 複数の入力は、点形式が同じで、座標の刻みが整数倍で合う場合だけまとめられます。丸めが必要な組み合わせは中止します。追記では、点形式や刻みが違っていてもかまいません。
- すべてメモリ上で処理します。1,065万点の変換は4コアで約20秒です。数億点には対応していません。
- 版0.5以前のファイルは開けません。元のLASから変換し直してください。
