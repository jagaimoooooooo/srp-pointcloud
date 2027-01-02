# CesiumJS用の部品

配布されているままのCesiumJSで `.srp` を表示します。ファイルを範囲読みし、ブラウザの中で3D Tilesの点群タイルに直してCesiumに渡します。事前の変換も、Service Workerも要りません。

```js
import { SrpSource, japanPlane } from './lib/cesium/srp-cesium.mjs';

const srp = await SrpSource.open('city.srp', { Cesium, project: japanPlane(8), geoid: 42 });
const tileset = await srp.tileset({ maximumScreenSpaceError: 1.5 });
viewer.scene.primitives.add(tileset);

const hit = await srp.pick(viewer.camera.getPickRay(position)); // hit.xyz、hit.attributes
```

`lib/core/` と `lib/cesium/` を、この並びのまま配信します。サーバーの条件は次のとおりです。

- 範囲取得（Range）に対応し、頼んだ範囲を206で返す。`.srp` を圧縮し直して返さない
- ページと別のオリジンから配信するときは、CORSで `Access-Control-Allow-Origin` を返し、`Access-Control-Allow-Headers` に `Range` を入れる
- 別のオリジンでは、`Access-Control-Expose-Headers: Content-Range` も返すのがよい。頼んだ範囲と違うデータが届いたときに、部品が気づいて3回まで頼み直し、だめならエラーにできる。このヘッダーが無いか見えないときは（同じオリジンでも）、データの長さだけを確かめる

## SrpSource.open(url, 指定)

| 指定 | 内容 |
| --- | --- |
| `Cesium` | CesiumJSの名前空間か、それを渡すPromise。Promiseなら、CesiumJSが届くのを待たずにファイルの先頭を読み始める |
| `project` | ファイルの座標 `[東, 北]` を `[経度, 緯度]`（度）に直す関数。日本の平面直角座標系は `japanPlane(系の番号)`。ほかの座標系はproj4などで作る。範囲全体が1つの式で、途中で折れたり局所的に補正したりしないなら、関数に `smooth = true` を付けると、開くときの計算が減る（`japanPlane` には付いている） |
| `geoid` | 標高に足すジオイド高（m）。数か、`(経度, 緯度) => m` の関数。省くと0 |
| `exact` | すべてのタイルで精密座標を読む。タイルの色は `true` でも上位6ビットで、元の色とのずれは255段階で最大2（版0.10。`hit.color` は元の色）。省くと `false`（#104）で、下に節の無い節の最後のタイル（いちばん近くで描くもの）だけが読む。ほかのタイルのずれは、節の一辺の1/2048まで（その節の点の間隔の約6%）で、画面で1画素を超えうるずれは `sharpen()` で直せる。全部で読むと、遅い回線で最初の点が遅くなる。点を選ぶとき（`pick`）は、見つけた点の精密座標を読む |
| `attributes` | `true` で、分類と強度をタイルに入れる。CustomShaderから `vsInput.attributes.class_intensity` で使う。1塊が1タイルになり、通信は増える。`'class'` なら分類だけを入れる（強度は0）。タイルは段ごとのままなので、途中の段で足りる視点では、`true` より通信が少ない。版0.10のファイルなら、通信量は写真の色のときより1割ほど増えるだけだが、リクエストは約1.5倍になる（中心部の幅1280で5.15 MB、75回から5.67 MB、109回）。版0.9までのファイルは、強度の分も読む |
| `layers` | 表示するレイヤーの名前の配列。省くと全部 |
| `stall` | データがまったく届かない時間がこの秒数を超えたら、そのリクエストを打ち切って頼み直す（3回まで）。省くと30、0なら打ち切らない。1つの応答に時間がかかっても、届き続けていれば打ち切らない。同じページの `.srp` のほかの応答が届いている間は順番待ちとみなし、10倍の時間まで待つ。Workerのスクリプトの読み込みには効かない |

- `tileset(指定)`：`Cesium3DTileset` を作る。指定はCesiumのものと同じ。`maximumScreenSpaceError` は、点の間隔が画面で何画素になるまで読むか
- `sharpen(tileset, scene)`：途中のタイルの点のうち、画面で1画素より大きくずれうるものだけを、精密な位置に動かす（#114）。視点の読み込みが終わり、0.3秒止まってから、その点の下位ビットだけを読む。`{ pixels, after }` で、許すずれ（画素）と待つ時間（ミリ秒）を変えられる。返り値は止める関数。動き続ける視点では働かない。透視投影のカメラだけに効く。CesiumJSの非公開の頂点バッファに書くので、CesiumJSの版を上げるときは `npm run test:cesium` で確かめる
- `pick(ray)`：視線に最も手前で当たる点の、元の座標、地球上の位置、レイヤー、全属性。無ければ `null`。それまでに読んだ塊から探す。`pick(ray, { onPoint })` とすると、属性を待たずに、座標が決まった時点で `onPoint` を呼ぶ
- `destroy()`：Workerと通信を止める。`scene.primitives.remove(tileset)` の後に呼ぶ

## 仕組み

- Cesiumの `Resource` を継承し、`clone`、`fetchJson`、`fetchArrayBuffer` を差し替える。何をどの順に読むかは、Cesiumが決める
- 1つの段（塊の中の一区切り）を1タイルにする。塊の途中の段で止められる
- 分割された索引は、Cesiumが必要としたときに外部タイルセットとして展開する。圧縮されたままのデータは、近い塊を表示したときに先に読んでおく（開いたときに分かっているページが、合わせて800 KB以内に近く並んでいれば、1回の要求でまとめて読む。合計が800 KBを超える大きなファイルでは、表示した塊のすぐ下のページだけを読む）
- 座標は、元の整数のままGPUへ渡し、塊ごとの1次式で地球上に置く。曲がりが0.5 mmを超える大きな塊だけは、2次式で計算したメートルの値（float32）を渡す。試験データでの、厳密な換算とのずれは最大0.02 mm
- 点を展開するWorkerが落ちるか、60秒答えないときは、新しいWorkerに替えて仕事を引き継ぐ。同じ仕事で2回落ちたら、そのタイルはエラーになる（Cesiumの `tileFailed` で分かる）。Workerが1つも起動できなければ、`open` も、その後のタイルも、理由を付けたエラーで終わる
- 色は、LASのsRGBからglTFの線形の値に直す

## 制限

- 粗い点は、細かい点が出ても大きいまま残る。Cesiumが点の大きさをタイルごとに決めるため
- リクエストが多い。HTTP/2以上での配信が前提
- 座標系とジオイド高は、ファイルから自動では決めない
- 確認したのはCesiumJS 1.148.1だけ。6,218万点（索引を分割、502 MB）を地理院タイルに重ねて表示できた。GPUのある端末、スマホの実機、地形との重ね合わせは未確認

試験は `npm run test:cesium`。
