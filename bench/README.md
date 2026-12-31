# 計測

`npm run metrics` 1回で、`docs/metrics.md` の数字を前（このブランチが `develop` から分かれた時点）と後（いまの作業）で測り、比べた表と採用の判定を出す。表は `bench/.local/last.md` にも書くので、そのままPR本文に貼る。

## 最初に1回だけ

```
npm run setup            # npm の依存、.venv、Playwright
```

- 変換の計測には静岡08ND8704の公開LAZが要る。既定の場所はリポジトリの隣の `../srp-data/shizuoka/08ND8704_org.laz`。ほかの場所なら `--laz=...`
- 表示の計測に使うデモデータ（Releases）は、無ければ自動で取ってくる（`gh` が要る）

## 使い方

| コマンド | 何をするか |
| --- | --- |
| `npm run metrics` | 全部を3回ずつ測り、中央値で比べる。採用を決めるときはこれ |
| `npm run metrics -- --quick` | 1回ずつ。当たりを付けるとき |
| `npm run metrics -- --only=file` | 変換だけ（大きさ、時間、メモリ、可逆、出力のバイト列） |
| `npm run metrics -- --only=viewer --line=net5` | 表示だけ、5 Mbpsだけ |
| `npm run metrics -- --cpu-draw` | GPUが無い環境などで、SwiftShader（CPU描画）で測る。表の条件にもCPU描画と表示 |
| `npm run metrics -- --base=ブランチかcommit` | develop から分かれた時点以外と比べる |
| `npm run metrics -- --build` | 形式を変えたとき。先にデモデータを作り直してから測る |

前の結果は commit ごとに `bench/.local/commits/` に残すので、分かれた時点が変わらない限り、前は1回しか測らない。結果はPCごとに違うので、同じPCで測った前後だけを比べる。

## 負荷テスト（点を増やすと、描画がどれだけ遅くなるか）

`npm run bench:load` は、比較デモの763万点を細部まで全部読み、同じものを0、1、2、4個と並べて、1フレームを描く時間を測る。SRP、3D Tiles、COPCで、同じ点数を同じ場所に描く。画面の更新の速さ（60 Hzなど）では頭打ちにならない。4個で約3,050万点になる。比較デモの `demo-srp.bin`、`tiles-meshopt-0.bin`、`demo-copc.bin` が要る（取り方は `README.md` の「開発」）。

形式の差だけを見るため、点の大きさは1画素にそろえ、陰影（eye dome lighting）、環境光の計算、地球の面、3D Tilesの色を直すシェーダーは外す。実際のページより軽い。SRPは既定の描き方（途中の段は粗い座標、最後の段は精密）で測る。途中で失敗したらそこで止め、測り終えた分の表に「注意」の行を付けて出す（終了コードは1）。

| 指定 | 意味 |
| --- | --- |
| `-- --copies 0 1 2 4 8` | 並べる数。メモリが足りないPCでは減らす |
| `-- --runs 1` | 回数（既定は3回の中央値） |
| `-- --keys srp tiles` | 形式を選ぶ |
| `-- --cpu-draw --copies 0 1 --size 480 360` | GPUの無い環境。1フレームに数秒かかる |

**違うPCの記録のそろえ方：** msとfpsは、PCが違うと比べられない。次の決まりで残す。

- 出た表を、環境の行（GPU、OS、スレッド数、Chrome、CesiumJS、画素数、commit）ごと、イシューかPRに貼る
- 人どうしで比べるのは、**同じPCの同じ回に測った3D Tilesとの比**（回ごとの比の中央値）。GPUが速くても遅くても、形式の差だけが残りやすい。GPUとCPU描画の比は混ぜない。CPU描画の1回だけの値は揺れが大きいので、差を言うときは3回以上測る（作ったときの試走では、763万点、480×360、4スレッドのLinuxで、SRPの比が1回ごとに0.91〜1.16だった）
- 変更の前後は、同じPCで両方測る。違うPCの前と後は比べない
- 点数、タイルの数、メモリは、PCによらず同じになる。違っていたら、測り方か版が違う

採用の判定（`docs/metrics.md`）には使わない。判定は `npm run metrics` で行う。

## サーバーの負荷（同時に何人まで見られるか）

`npm run bench:server` は、SRPを見る人が同時に増えたときの、サーバーの応答を測る。1人が1本のHTTP/2接続を持ち、比較デモの `demo-srp.bin` の最初の視点と、決まった場所への移動で読む範囲を、同じ順で頼む。範囲は `ranges.py` がブラウザで記録し（約20秒）、`viewer/` のデータか部品が変わったら記録し直す。どの範囲が1つにまとまるかは、記録したPCの速さでも少し変わる。結果を比べるときは、同じ `bench/.local/ranges.json` を使う。先に `npm run build:cesium` が要る。描画も展開もしない。

1つの視点のタイルは、まとめて頼む。CesiumJSは、粗いタイルが届いてから細かいタイルを頼むので、遠いサーバーでの実際の表示は、この表より往復の数回分だけ遅い。最初の視点の、ヘッダーと属性の読み取りは、本物と同じく1つずつ頼む。

全員が同じ瞬間に始め、その後は人ごとに違う長さで休む。近いサーバーでは1つの視点が数msで終わるので、休みがあると、接続は人数分あってもリクエストはあまり重ならない。一番混んだときを見るには `--pause 0` で測り、表の「同時の最大」で確かめる。

自分のサーバーに `viewer/demo-srp.bin` を置いて測る：

`npm run bench:server -- --url https://自分のサーバー/demo-srp.bin --mine --clients 1 5 10 25 50`

| 指定 | 意味 |
| --- | --- |
| `--url` | 測るファイル。省くと、このPCの `h2.mjs` を測る（道具の確認用） |
| `--mine` | 自分のサーバーか、持ち主の了解があること。**ほかの人のサーバーには負荷をかけない** |
| `--cold` | 毎回違うURLにして、CDNなどのキャッシュを避ける。付けないと、最初の人の後はキャッシュの効いた値になる |
| `--split` | 近い範囲を1つのリクエストにまとめずに頼む（まとめる効果を見る） |
| `--slow 10 --slow-kbps 1000` | `--clients` のほかに、遅い回線の人を10人足す。時間の列には含めない |
| `--threads 2` | 測る側のスレッド数（既定は2）。測る側のCPUが足りないという注意が出たら、コアの数まで増やす |
| `--pause 0` | 視点の間の休み（ms、既定は約1000） |
| `--pid 番号` | 同じPCのサーバーのCPUとメモリも測る（Linuxだけ） |
| `--insecure` | 自己署名の証明書を許す |

結果を残すときは、出た条件の行のほかに、サーバーの構成、リージョン、キャッシュの設定、測る側との距離（pingの時間）を書く。別のPCのサーバーのCPU、メモリ、接続数は、そのサーバーの道具で見る。測る側の回線が先に埋まることもあるので、「受信 Mbps」が回線の速さに近ければ、人数を増やしても意味がない。

## 基準の値を作り直す

データ（手順1、4、5）は、変換の出力が変わったら必ず作り直す（`metrics` の表で「出力のバイト列」が変わった、または版を上げた）。前のデータのままだと、Pagesの `sha256sum --check` や、新しい読み取りでの比較デモが落ちる。基準の値（手順6）は、採用して値が変わるときだけ書き換える。ビューワーだけの変更なら、データは作り直さない。ただし表示の時間などが変わることはあるので、基準の値は `metrics` の表で確かめ、変わったら書き換える。

バイト列は `srp-convert` の版（`Cargo.lock`）と Rust の版で決まる。CI は Rust 1.100.1 で作り直して照合するので、手元も同じ版で作る（`rustup default 1.100.1`）。CIの照合（`sha256sum --check`）は FAILED と出すだけで値を出さないので、CIから値を写すことはできない。合わないときは、手元の Rust の版を確かめて作り直す。

1. `npm run metrics -- --build` を回す。比較デモの5ファイルを元のLAZから作り直し（`build:demo -- --source <LAZ>`）、そのデータのまま測る。`--source` なしの `build:demo` は `viewer/demo-copc.bin` から作り、木が少し変わるので使わない
2. 出た表（`bench/.local/last.md`）を、すぐPR本文に貼る。後で `--only=file` などを回すと `last.md` が上書きされる。`build:demo` が端末に出す各ファイルのバイト数も貼る（`last.md` にも `.json` にも残らない）
3. 比較に使うほかの形式の値も `metrics` の `.json` から取る。間でデータを作り直さない
4. `npm run build:center` で中心部の点群も作り直す。`npm run convert -- ../srp-data/shizuoka/08ND8704_org.laz viewer/shizuoka-08ND8704.srp` で、元のLAZをそのまま変換したもの（examples/cesium と、`scripts/figures.mjs` の図が使う）も作り直し、`npm run verify` で全点の一致を確かめる（`npm run verify -- viewer/shizuoka-08ND8704.srp`。ファイルの指定が要る）。図の数字が変わったら、`node scripts/figures.mjs` で数字のJSONを書き、`node scripts/py.mjs scripts/figures.py` で描き直す
5. 作り直したデータを置く：
   - Releasesに新しいタグで、比較デモの5ファイルと `shizuoka-08ND8704.srp` の6つを上げる（前のタグは消さない。上げるのは本人の承認のあと）。説明には、作ったcommit、命令、各ファイルのバイト数とB/ptを書く。前のタグのデータは、後のコードで作り直しても合わないことがある（#65）
   - `scripts/demo-data.sha256`（5ファイルと `shizuoka-center.srp`）、`.github/workflows/pages.yml` の `DATA_TAG`、`.claude/CLAUDE.md`・`README.md`・`viewer/README.md`・`examples/README.md` のタグ名と大きさ、`viewer/tiles-*.json` をコミットする
   - ページの読む範囲の図と数字を `node scripts/py.mjs scripts/shots.py --write` で作り直す（`.venv` の Python を使う）
6. 基準の値を書き換える：`docs/metrics.md`（判定に使う）、`docs/benchmarks.md`、`README.md`、`viewer/webgl.html` の#how、#exact、#pack（見出しの割合も）、#results、#use の節、`viewer/index.html` の冒頭と下の注記、`output.md` の「残っている制限」。全部そろえ、値には表を貼ったPRの番号を添える。PCの構成（CPU、GPU、OS、Node、Rust）をPRに書く

## 置き場所

```
bench/
  run.mjs        npm run metrics の本体。前後を測って表と判定を出す
  file.mjs       変換の指標（1つの checkout の変換ツールで静岡を変換する）
  cesium.py      表示の指標。CesiumJS の入口を1形式ずつ（?measure=<形式>）、このPCの GPU で描く。bench/h2.mjs が HTTP/2 で配り、回線は Chrome の回線のまね（CDP。要求ごとの遅れと、全体で1本の速さ）。--net、--cpu、--site、--cpu-draw（CPU で描く）
  decode.mjs     展開だけの速さ（npm run bench:decode）
  load.py        負荷テスト（npm run bench:load）。load.mjs はそのページの中身で、サイトには載せない
  server.mjs     サーバーの負荷（npm run bench:server）。ranges.py は、そこで頼む範囲をブラウザで記録する
  results/       2026-12-25までの古い計測の記録。もう足さない。新しい結果は .local/ に残り、PR本文に貼る
  .local/        手元の結果（Gitに入れない）
    commits/     前（分かれた時点など）の結果。commit ごと
    last.md      最後の表
../<このフォルダの名前>-bench-base/<commit>/   前を測るための作業コピー（git worktree）。リポジトリの外に置き、新しい2つだけ残す
```

## 測るもの

表示は、CesiumJS の入口（`viewer/index.html?measure=<形式>`）で1形式ずつ、経路の始めを開いてから5か所へ移動する。既定はこのPCの GPU で描き、GPUを使えない環境では `--cpu-draw` でSwiftShader（CPU描画）を選べる。結果の条件にはGPUかCPU描画かも出るため、別の描き方の結果を混ぜない。SRP は既定の描き方（途中の段は粗い座標、最後の段は精密、#104）の `srp` と、全部精密の `srp-exact` の両方を測り、最後の視点で精密に描いた点の割合と、粗い座標のずれ（画素）も出す。表の判定は `srp` で決める。`sharpen()`（#114）を使った値は、`bench/cesium.py --keys srp --query "&exact=near"` で測る。条件は3つ：5 Mbps・往復100 ms、100 Mbps・往復20 ms、100 Mbpsで画面の処理を4分の1に落としたもの（展開のWorkerは遅くならない。スマホの再現はまだ）。指標の一覧と採用の基準は `docs/metrics.md`。
