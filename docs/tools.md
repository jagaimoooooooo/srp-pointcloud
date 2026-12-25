# SRP 試作ツール（版0.7、仕様は草案）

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
| `lib/node/relay.mjs`、`relay-source.mjs`、`relay-worker.mjs`、`relay.html` | 中継サーバー。HTTPとキャッシュ、点群を探して読む処理、塊の変換、一覧のページ |

## 中継サーバー

COPCを変換せずに置いたまま、ビューワーが求めた塊だけをその場でSRPの符号に変えて返します。使い方は、地図タイルのサーバー [Martin](https://maplibre.org/martin/) にならいました。リポジトリの中で実行してください（配布用のzipには入っていません）。

```sh
npm run relay -- ./pointclouds                              # フォルダーの中のCOPCと .srp を配信
npm run relay -- a.copc.laz https://example.com/b.copc.laz  # ファイルとURL
npm run relay -- s3://bucket/key.copc.laz                   # 公開されているS3
```

`http://localhost:3000/` を開くと点群の一覧が出ます。選ぶとビューワーで表示します。

| 指定 | 内容 |
| --- | --- |
| `--listen=127.0.0.1:3000` | 待ち受けるアドレスとポート。初期値では、ほかのPCからはつながらない |
| `--cache-size=512` | 変換した塊を覚えておくメモリ（MB）。0で使わない |
| `--threads=4` | 使うCPUコアの数。指定しなければ自動で、最大8 |
| `--recursive` | 下のフォルダーも探す |
| `--cors` | ほかのサイトのページからの読み込みを許す |

起動すると、粗い塊を先に変換しておきます。開くのが起動の数秒後なら、最初の表示はほぼ待ちません。

応答の時間（ミリ秒）。COPCのAutzen 1,065万点、GPUのない4コアのクラウド環境、5回起動した中央値です。同じPCの中から読んだので、利用者の回線の時間は入っていません。

| | COPCが同じPCにある | COPCがS3にある |
| --- | --- | --- |
| 起動直後に開く：全体の粗い表示（階層0〜1） | 618 | 945 |
| 起動直後に開く：階層0〜2の17塊すべて | 1,052 | 1,448 |
| 起動の3秒後に開く：全体の粗い表示 | 8 | 7 |
| 起動の3秒後に開く：階層0〜2の17塊すべて | 362 | 600 |
| 拡大した場所の塊がすべてそろうまで（12か所の中央値） | 225 | 453 |
| 同、最も遅い場所 | 386 | 581 |
| 同じ塊をもう一度 | 12 | 11 |

- 扱えるのはCOPCと `.srp` だけです。ふつうのLASとLAZは、先に `npm run convert` で変換してください。見つけても飛ばし、理由を表示します
- X、Y、Zの刻みが違うCOPCは扱えません
- 認証が必要なS3は読めません
- 1つの塊を途中までは読めません。塊ごとの通信量は、変換済みの `.srp` より多くなることがあります
- 点群を足したり差し替えたりしたら、起動し直してください
- 認証や暗号化（HTTPS）はありません。外に公開するときは、手前に別のサーバーを置いてください

応答の形式は `format/RELAY.md` にあります。

## 注意

- 点の並び順は元のファイルと変わります。原本は消さないでください。
- 1回に変換できる入力は256ファイルまでです。それより多いときは、先にまとめるか、残りを `append.mjs` で足してください。
- `--box` で切り出したファイルをLASへ戻すと、ヘッダーの点数と範囲は切り出した後の値になります。
- 複数の入力は、点形式が同じで、座標の刻みが整数倍で合う場合だけまとめられます。丸めが必要な組み合わせは中止します。追記では、点形式や刻みが違っていてもかまいません。
- すべてメモリ上で処理します。1,065万点の変換は4コアで約20秒です。数億点には対応していません。
- 版0.6以前のファイルは開けません。元のLASから変換し直してください。
