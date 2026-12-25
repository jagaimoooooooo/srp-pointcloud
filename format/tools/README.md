# SRP 試作ツール（版0.6、仕様は草案）

LAS / LAZ / COPC を `.srp` に変換し、壊れていないかの検査、後からの追記、LASへの復元をします。

```sh
npm install
node --max-old-space-size=6000 convert.mjs input.laz output.srp                  # 重なりを別レイヤーに分ける
node --max-old-space-size=6000 convert.mjs a.laz,b.laz merged.srp                # 1つの計測として統合
node --max-old-space-size=6000 convert.mjs 2019=old.laz 2024=new.laz city.srp    # 時期ごとのレイヤーにする
node --max-old-space-size=6000 append.mjs city.srp 2026.laz                       # 後から計測を足す
node --max-old-space-size=6000 verify.mjs output.srp                             # 全点を塊ごとのCRC32で検査
node --max-old-space-size=6000 restore.mjs output.srp restored.las               # LASへ戻す
```

変換のオプション

| 指定 | 内容 |
| --- | --- |
| `--no-overlap` | 重なりを別レイヤーに分けない |
| `--page=4096` | 索引を分割する大きさ |
| `--threads=4` | 使うCPUコアの数。指定しなければ自動 |

| ファイル | 内容 |
| --- | --- |
| `format.mjs` | ヘッダー、索引、展開、段ごとの点間隔（Nodeとブラウザ共用） |
| `codec.c` / `codec.wasm` | 間引き、圧縮、展開。`build.sh` で再ビルド（`pip install ziglang` が必要） |
| `convert.mjs` / `node-coder.mjs` | 変換。塊ごとの圧縮は複数のコアで行う |
| `append.mjs` | 追記。すでにある点と索引は書き換えない |
| `verify.mjs` / `restore.mjs` / `tools.mjs` | 検査と復元 |

1回に変換できる入力は256ファイルまでです。それより多いときは、先にまとめるか、残りを `append.mjs` で足してください。
`--box` で切り出したファイルをLASへ戻すと、ヘッダーの点数と範囲は切り出した後の値になります。
点の並び順は元のファイルと変わります。版0.5以前のファイルは開けないので、元のLASから変換し直してください。
追記したファイルをLASへ戻すときは、`restore.mjs` の最後に計測の番号（0から）を付けます。公式サイトのデモは、追記した部分の表示にまだ対応していません。
原本は消さないでください。
