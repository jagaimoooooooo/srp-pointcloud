# 実験コード

形式を決めるまでに使ったコードを、当時のまま残したものです。動かすための保守はしていません。パスは当時の作業フォルダー（`/home/claude/vopc`、`/tmp/w`）のままで、今の `src/` とは合わないものもあります。普段使うものは `test/`、`bench/`、`tools/` にあります。

| ファイル | 調べたこと |
| --- | --- |
| **v0.3** | |
| `codec_exp.mjs`、`prec.mjs`、`ent.c` | 圧縮方式の比較、位置のビットごとの重さ、情報量の見積もり |
| `views.mjs`、`views2.mjs`、`ablate.mjs`、`layout.mjs` | 視点ごとの通信量とリクエスト数、工夫ごとの効き目、並び順 |
| `ov.py`、`ov2.py`、`density.mjs` | 飛行コースの重なりと、統合したときの密度差 |
| `bench*.py`、`prof.py`、`vis.py` | ブラウザでの計測、1フレームの内訳、見えている塊の割合 |
| **v0.4** | |
| `attr.py`、`gps.py` | 属性の列ごとの縮み方、GPS時刻の並べ方 |
| `slow.py`、`t.py`、`t1.py` | 低速回線での動作、範囲取得の有無 |
| **v0.5** | |
| `den.c`、`cmp.py`、`r_*.txt` | 割合で減らす方法と一定密度の比較（版0.5の根拠） |
| `ov.py`、`ov.mjs` | 密度の違う計測を重ねる実験 |
| `rt.py` | 往復試験の元の形 |
| `geo*.c`、`attr.py`、`path.c`、`gps*.py`、`pos.py`、`req.mjs` | 版0.6の案の見積もり。平面と高さの分離、近くの点からの予測、取得順、GPS時刻、並び順 |
| `upd.py`、`fill5.py` | サイトを版0.4から版0.5へ移したスクリプト |
| **v0.6** | |
| `codec_grid.c`、`codec_v2.c`、`codec_v3.c` | 近い点の探し方の途中の版。展開を速くする過程 |
| `prof.mjs`、`speed.mjs`、`col.mjs`、`tick.mjs` | 展開の内訳、版0.5との速度比較、列ごとの大きさ、時計の刻みの検出 |
| `upd6.py`、`fill6.py`、`shots.py` | サイトを版0.6へ移したスクリプト、画像の撮影 |
| **v0.7** | |
| `codec_knobs.c` | 近い点の手がかりをコンパイル時に切り替えられる復号器（同じ段の点を見るか、点の数、探し方、色の距離）。表の変種はすべてこれから作った |
| `variant.ps1`、`all.ps1`、`wasm.ps1` | 変種ごとにビルドし、デモを変換し、照合と往復試験をする（Windows、PowerShell） |
| `multi.mjs`、`bench.mjs`、`bench-all.ps1` | 複数の変種を1つのプロセスで交互に測る展開の計測。`bench/decode.mjs` より揺れが小さい |
| `segstats.mjs`、`demo-check.mjs` | 最初の段にある点の割合、任意のSRPとデモのCOPCの照合 |
| `flaky.py`、`stress.py` | 往復試験の小さいファイルの変換を何度も（`stress.py` は同時に複数）繰り返す。変換のプロセスがたまに落ちる件の調査。引数で版0.6の `lib/` の写しも指定できる |
