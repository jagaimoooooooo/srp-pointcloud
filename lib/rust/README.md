# Rust版の変換ツール（試作）

LAS / LAZ / COPC を `.srp` に変換します。手順は `lib/node/convert.mjs` と同じで、圧縮と間引きの計算は、同じ `lib/core/codec.c` を取り込んで直接動かします。検査と復元は、これまでどおり `lib/node/` を使います。

```sh
cargo build --release          # Rust と、Cコンパイラー（GCC か clang）が必要
target/release/srp-convert input.laz output.srp
target/release/srp-convert append city.srp 2026.laz   # 後から計測を足す
```

指定できるのは `--page`、`--no-overlap`、`--threads`、`--box`、`--dump` です。意味は [docs/tools.md](../../docs/tools.md) と同じです。

## Node版との比較（2026-12-25）

4コアのクラウド環境（Xeon 2.3 GHz、メモリ16 GB）。どちらも同じコア数、同じ `codec.c`（順位を塊ごとに1回だけ数える版）で、重なりを分ける既定の設定。

| 点群 | コア | 時間、Node版 | 時間、Rust版 | 最大メモリ、Node版 | 最大メモリ、Rust版 | 回数（Node版、Rust版） |
| --- | --- | --- | --- | --- | --- | --- |
| 静岡08ND8704（LAZ、763万点） | 4 | 21.9秒 | 7.2秒 | 1,012 MB | 293 MB | 3、3（中央値） |
| 同上 | 1 | 59.7秒 | 25.8秒 | 431 MB | 80 MB | 2、2（平均） |
| 分類済みAutzen（COPC、1,065万点） | 4 | 25.9秒 | 9.1秒 | 727 MB | 148 MB | 1、2（平均） |
| 静岡08ME2849（LAS、2,292万点） | 4 | 74.3秒 | 25.8秒 | 1,486 MB | 345 MB | 1、2（平均） |

計測した機械の速さは時間帯で1〜3割揺れる。表は続けて測った値どうしで比べた。

ファイルの大きさはほぼ同じです。静岡08ND8704は57,396,628と57,397,232バイト、08ME2849は285,261,978と285,368,911バイト（Rust版が0.04%大きい）。

## 確認したこと

- 3つの点群とも、八分木、表示用の点、精密座標、強度と分類の符号が、Node版とバイト単位で同じ。違うのはdeflateのライブラリ（zlibとlibdeflate）を通る部分だけ
- 3つの点群とも、`verify.mjs` で全点一致。`restore.mjs` でLASに戻し、全レコードの全バイトが元と一致（並び順を除く）
- `test/roundtrip.py` に全部合格（80件）：`SRP_CONVERT=lib/rust/target/release/srp-convert python3 test/roundtrip.py`
- ビューワーで、Node版の出力と同じ画面になり、点の属性も読める。索引を分割したファイルも表示できる
- コア数（静岡で1と4、Autzenで2と4）、GCCとclang、SSE4.1を使う版と使わない版で、出力が同じ

## 劣る点と、まだのこと

- 間引きの手順、八分木、後ろ側の列、索引の書き出しは、Node版と二重の実装になる（Rustで約2,500行）。形式を変えると両方を直すことになる。`codec.c` は共通
- OSごとにビルドと配布が要る。`.github/workflows/converter.yml` が作って試験し、タグ `srp-convert-v…` を付けるとReleasesに載せる。署名はしていない
- wasmでは、追記と `--dump` は使えない
- 1ファイル2,292万点より大きい点群では試していない

## 追記、`--dump`、古いLAZ（2026-12-26）

- 追記は、足す部分を元のファイルの後ろへ直接書く。最後に先頭部分の8バイトを書き換えるまで、読む側には元のファイルのままに見える。途中で失敗したら元の長さに戻す。静岡08ND8704にAutzen（1,065万点）を足して9.2秒、最大144 MB、`verify.mjs` で全点一致
- `--dump` の `rec.bin` と `nodes.json` は、静岡08ND8704でNode版とバイト単位で同じ
- 塊の表がないLAZと、塊に分かれていない最初期のLAZは、先頭から1コアで展開してから変換する。試したのは合成したファイルだけで、古いソフトが書いた実物では試していない。同じファイルで、Node版はlaz-perfの中のエラーで止まった

## 仕組み

`build.rs` が `codec.c` を読み、作業用の大域変数をスレッドごとに分けてからコンパイルする。`codec.c` の大域変数が増えたり変わったりすると、ビルドを止めて知らせる。WebAssemblyのSIMD命令は `native/wasm_simd128.h` で置き換える。

## wasmと実行環境（2026-12-26）

同じソースを `wasm32-wasip1` 向けにもビルドできる。静岡08ND8704（763万点）を1コアで変換した結果。どれも、順位を数え直していた古い `codec.c` で測った。1回だけの計測で、直接実行だけは31.3秒と35.1秒の2回。

| 動かし方 | 時間 | メモリ |
| --- | --- | --- |
| 直接実行（x86-64） | 31〜35秒 | 98 MB |
| wasm、Node 22 | 41.7秒 | 167 MB（うちwasm 93 MB） |
| wasm、Chromium のWorker、ファイルはメモリ | 43.0秒 | wasm 93 MB + ファイル 579 MB |
| wasm、Chromium のWorker、ファイルはOPFS | 43.2秒 | wasm 93 MB |
| 今のNode版（JavaScript + `codec.wasm`） | 60.3秒 | 451 MB |

- 出力は、直接実行とwasmで1バイトも違わない
- 今の `codec.c` では、Node上のwasmは28.4秒
- wasmの大きさは814 KB（gzipで289 KB）。表示に使う `codec.wasm` は59 KB（同20 KB）なので、ビューワーの読み込みはこちらのままにする
- Node標準の `node:wasi`（22.24）では途中で落ちた。原因は調べていない。計測には、ファイルの読み書きだけを受け持つ小さな自作の部品を使った
- relaxed SIMDは使わない。機種で結果が変わりうるので、予測が合わなくなる

### 複数コア（2026-12-26）

共有メモリは使わない。使うにはページに特別なHTTPヘッダーが要り、GitHub Pagesでは付けられないため。代わりに、コアごとのWorkerで別々のwasmを動かし、途中のファイルだけを共有する。どのwasmも同じ手順を最初から進み、点を扱う重い繰り返しだけを `wasm/crew.mjs` が1件ずつ配る。結果は全員に送る。

今の `codec.c`、4コアの同じ機械で1回ずつ測った。

| 点群 | 動かし方 | コア | 時間 | メモリ |
| --- | --- | --- | --- | --- |
| 静岡08ND8704（763万点） | 直接実行 | 4 | 7.6秒 | 285 MB |
| 同上 | wasm、Node 22 | 4 | 9.9秒 | 485 MB |
| 同上 | wasm、Node 22 | 1 | 28.9秒 | 192 MB |
| 同上 | wasm、Chromium | 4 | 10.0秒 | wasm 310 MB |
| 同上 | wasm、Chromium | 1 | 28.7秒 | wasm 92 MB |
| 分類済みAutzen（1,065万点） | wasm、Node 22 | 4 | 12.2秒 | 396 MB |
| 静岡08ME2849（2,292万点） | wasm、Node 22 | 4 | 33.9秒 | 646 MB |

- 出力は、どれも直接実行と1バイトも違わない。Node上のwasmで `test/roundtrip.py` の74件に合格
- ブラウザで複数コアを使えるのは、OPFSのファイルを複数のWorkerから同時に開ける場合だけ（Chrome 121以降の `readwrite-unsafe`）。開けないブラウザでは1コアで動く。この切り替えは、Chromiumで開けないことにして確かめた。SafariとFirefoxの実機では試していない
- 直接実行より約3割遅い（静岡08ND8704）。メモリは、どのwasmも点以外の計画を丸ごと持つので多い
- ブラウザでは途中のファイルと出力をOPFSに置く。空き容量が足りないとエラーで止まる
- スマートフォンでは試していない。変換の画面もまだない

```sh
lib/rust/wasm/build.sh                                  # wasm/srp-convert.wasm を作る。準備は中のコメントに
node lib/rust/wasm/convert-node.mjs input.laz out.srp   # 引数は直接実行と同じ
```

ブラウザからは `wasm/convert-web.mjs` の `srpConvert([file], { log })` を呼ぶ。
