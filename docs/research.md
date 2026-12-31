# 調べた文献と、試して見送った案

Schützら2022とGoelら2024は公開ページを開いて確認し、ほかは検索で得た要旨と抜粋で確認しました。全文の精読や再現実験はしていません。

## 文献

文献と採用した考え方の一覧は [design.md の「参考にした論文」](design.md#参考にした論文) にあります。版0.6で新しく使ったものは次の5つです。

| 文献 | 使いどころ | 効果（実測） |
| --- | --- | --- |
| [MPEG G-PCC](https://arxiv.org/abs/2106.12236)（解説） | 近くの3点からの予測 | 表示用の点が13%減 |
| [LASzip](https://www.cs.unc.edu/~isenburg/lastools/download/laszip.pdf)、[Pcodec 2025](https://arxiv.org/abs/2502.06112) | 取得順の並びと、時計の刻みで数えるGPS時刻 | 元のAutzenの属性が55%減 |
| [Moonら 2001](https://drum.lib.umd.edu/handle/1903/804) | 塊をヒルベルト曲線の順に並べる | 試算で14%、計測では2%のリクエスト減 |
| [Eye-Dome Lighting](https://www.kitware.com/eye-dome-lighting-a-non-photorealistic-shading-technique/) | デモの奥行きの陰影 | 見た目。通信量は増えない |

次の段階の候補は、GPUでの展開（[Goelら 2024](https://www.cg.tuwien.ac.at/research/publications/2024/goel-2024-rdr/)）と、見えない塊を読まない処理（[Kaplanら 2026](https://github.com/ekaplan19/Streaming-massive-LiDAR-point-clouds-in-the-browser-with-WebGPU-visibility-feedback)）です。

## 試して見送った案

| 案 | 結果 |
| --- | --- |
| 1、1/2、1/4の割合で減らす（版0.4） | 同じ大きさの穴に収めるのに点が多く要る。間隔をそろえると35〜44%少なくて済む |
| 密な場所を無制限に深く割る | 塊が216個から19,624個に増える |
| 1階層を3段にする | 通信量は減らず、読む断片が増える |
| 2段ずつまとめて並べる | リクエストは13%減るが、余分な通信が14%に増える |
| 遠景の点を周囲の平均色にする | 今の色との差が255段階で1〜7しかない |
| 近くの点から面を推定し、精密座標を縮める | 1点0.01バイトしか減らない |
| 近い点の探索で、同じ段の直前16点まで見る（今は8点） | 容量が約0.15%しか減らない |
| 展開の途中結果を多く残す（2 MB以上） | 展開は少し速くなるが、メモリが増える。1 MBを選んだ |
| 学習モデルによる可逆圧縮 | 閲覧側にモデルの実行が必要になる |

![割合で減らす方法と、間隔をそろえる方法の比較](images/thinning-compare.png)

実験に使ったコードは、コミット 44bb396 の `research/` にあります（一覧は `git show 44bb396:research/README.md`）。今のツリーには入れていません。
