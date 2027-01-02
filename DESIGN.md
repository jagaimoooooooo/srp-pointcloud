---
version: alpha
name: SRP
description: 点群形式SRPの紹介サイトとデモ。いつも暗い紺の地に、細い大きな文字と実データの点群を置き、オレンジを1つだけ使う。
colors:
  primary: "oklch(70% 0.135 45)"
  primary-2: "oklch(81% 0.07 52)"
  on-primary: "oklch(20% 0.04 41)"
  deep: "oklch(18.5% 0.027 245)"
  tile: "oklch(23.2% 0.031 244)"
  tile-2: "oklch(28.8% 0.036 242)"
  rule: "oklch(35.3% 0.035 240)"
  ink: "oklch(95% 0.008 242)"
  mute: "oklch(75.3% 0.021 239)"
  cool: "oklch(70% 0.035 238)"
  cool-2: "oklch(58% 0.03 238)"
typography:
  headline-display:
    fontFamily: Figtree
    fontSize: 200px
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: -0.06em
  headline-lg:
    fontFamily: Figtree
    fontSize: 80px
    fontWeight: 400
    lineHeight: 1.18
    letterSpacing: -0.04em
  headline-md:
    fontFamily: Figtree
    fontSize: 48px
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: -0.03em
  headline-sm:
    fontFamily: Figtree
    fontSize: 27px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: -0.02em
  figure:
    fontFamily: Figtree
    fontSize: 96px
    fontWeight: 400
    lineHeight: 1
    letterSpacing: -0.055em
  body-md:
    fontFamily: Figtree
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.8
  body-sm:
    fontFamily: Figtree
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.6
  label-md:
    fontFamily: Figtree
    fontSize: 17px
    fontWeight: 500
    lineHeight: 28px
  caption:
    fontFamily: Figtree
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.6
  code:
    fontFamily: ui-monospace
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.8
rounded:
  none: 0px
  sm: 4px
spacing:
  section: clamp(88px, 10vw, 150px)
  gutter: max(16px, 3.2vw)
  page-max: 1440px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.none}"
    padding: 10px 24px
    height: 48px
  button-text:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    height: 44px
  band:
    backgroundColor: "{colors.tile}"
    textColor: "{colors.ink}"
  point-screen:
    backgroundColor: "{colors.deep}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  file-map:
    backgroundColor: "{colors.tile-2}"
    textColor: "{colors.primary}"
  floating-panel:
    backgroundColor: "color-mix(in oklch, oklch(18.5% 0.027 245) 90%, transparent)"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: 12px 16px
---

# SRPのデザイン

対象は `viewer/`（紹介サイト、デモ、`viewer/cesium/`）です。`examples/` は `lib/` の使い方を示す最小の画面なので、対象にしません。共通の値は `viewer/site.css`、ページごとの値は各HTMLのCSSにあります。変えるときは、CSSとこの文書の両方を直します。

## Overview

主役は実データの点群です。暗い紺の地に点群を大きく映し、細くて大きな文字と数字を重ねます。箱やカードで囲まず、余白と1pxの罫線で分けます。飾りのための絵や影は付けません。Hallmarkの指針（AIらしい定型表現を避ける）にも合わせます。

ページは5つです。`index.html` がトップ、`compare.html` が3形式を見比べる画面、`webgl.html` が形式の詳しい説明、`open.html` が手持ちの点群を開く画面、`cesium/` が静岡市中心部の地図です。点群を動かして見比べる場所は `compare.html` の1か所にまとめます。

## Colors

色は `oklch()` で書き、CSSの変数名はトークン名と同じです（`primary` は `--mark`、`primary-2` は `--mark-2`、`on-primary` は `--on-mark`）。端末の明暗の設定にかかわらず、いつも暗い配色にします。

- **オレンジ（primary）:** ただ1つの強調色。鮮やかさを抑えた値で、主な操作のボタン、SRPを表す数字、点の図、帯、選んでいる項目の下線、フォーカスの枠に使う。広い面を塗らない
- **薄いオレンジ（primary-2）:** しくみの図の2段目の点だけ
- **紺（deep、tile、tile-2）:** 地、地を分ける帯、ファイル全体を表す帯
- **白（ink）と灰（mute、rule）:** 文字、説明文、罫線
- **青灰（cool、cool-2）:** 比較相手（3D Tiles、COPC）の図と帯。SRPより目立たせない

WebGLで描く点の色は `viewer/top.mjs`、`viewer/logic.mjs`、`viewer/compare.html` のシェーダーに、上の色を0から1の値で書いています。点群の図の地の色は、`deep` のほかに `viewer/points.mjs`、`viewer/open.mjs`、`viewer/compare.html`、`scripts/shots.py`、`scripts/figures.py` にも値があります。色を変えるときは、これらの値も直します。

CesiumJSの地図のページの地球の色（`#2b3a47`）と分類色は、`viewer/cesium/index.html` の値を正とします（`viewer/open.mjs` にも同じ値があります）。地図とデータの色なので、画面の色には使いません。

## Typography

欧文と数字は Figtree（`viewer/font.css` に埋め込み）、和文は Zen Kaku Gothic New（400、500）で、代わりはヒラギノ角ゴ、游ゴシックです。`viewer/cesium/` はWebフォントを読まず、端末の書体で14px / 1.6にします。

- 見出しと大きな数字は400。太くせず、大きさと字間（-.02em から -.06em）で差をつける
- トップの `h1` は `clamp(54px, min(12.2vw, 21vh), 200px)`、`h2` は `clamp(32px, 5.2vw, 80px)`、続く小さな節の `h2` は `clamp(28px, 3.2vw, 48px)`
- 太字（600）は表の「その行で一番よい値」にだけ使う
- 文章の幅は主な説明で42em、注記で52emまで
- 数字は `tabular-nums`。コードは `ui-monospace`
- 日本語の見出しは語の途中で折れないように `span` で区切る

## Layout

- 中央寄せで最大 `page-max`、左右の余白は `gutter`、節の間は `section`
- 点群の画面（トップの最初の画面、しくみの図、`compare.html`）は、画面の幅と高さをいっぱいに使う
- 2列と3列は820px以下で1列にする。`compare.html` は700px未満で3つの画面を縦に並べ、820px以下で設定を「設定」ボタンの中に入れる
- `open.html` は、点群と操作欄を罫線で分け、点群の上に部品を重ねない。幅820px以下では、値を下に、設定を「設定」ボタンの中に置く。横向きのスマホ（高さ480px以下で、幅が560pxより広い）では横に並べたままにする。補足の説明は「詳しく」に畳む
- 横スクロールを出さない。幅1280と390で確かめる

## Elevation & Depth

影は使いません。区切りは地の色の違い（deep、tile）と1pxの罫線（rule）で示します。点群に文字を重ねる所には、地の色から透明へのぼかしか `floating-panel`（90%の紺）を敷いて、読みやすくします。

## Shapes

ボタン、帯、画像は角を丸めません。4pxの角丸を付けるのは、`viewer/cesium/` の地図に重ねる操作部だけです。点は丸く描きます。

## Motion & Micro-interaction

動きは点群としくみを説明するためだけに使います。

- トップの点群は粗い段から順に現れ、ゆっくり向きを変える。「止める」ボタンを付ける
- しくみの図は画面に固定し、スクロールの位置で「分ける」「並べる」「選んで読む」と進む。視点は小さな白い点で示し、名前の札は付けない
- 通信量の点の図は、スクロールに合わせて左から現れる
- `prefers-reduced-motion` では、自動の動きを止めて最後の状態を見せる。しくみの図を固定しない縦長の画面（高さ1400px超）では、3つの説明を全部出す

## Voice & Content Strategy

- **調子:** 本文は「です・ます」で、事実だけを短く書く。感嘆符と宣伝の言い回しは使わない
- **数字:** 測った値だけを、条件と一緒に書く。劣る点も隠さない。トップの表は、相手が勝つ行も同じ見せ方にする
- **その場の実測:** `compare.html` の秒数は見ている端末で読んで描いた時間だけを出す。見積もりは混ぜない。設定の説明では「SRPが速くなる」のような結果を約束しない
- **用語:** 「塊」「段」「索引」「精密座標」「区画」。形式名は SRP、COPC、3D Tiles。サイトではSRPの版を「バージョン0.10」のように書く
- **ボタンとリンク:** 押すと起こることを動詞で書く（「3つの形式を見比べる」「読み直す」「コピー」）
- **待ちと失敗:** 何をしているか、何が失敗したかを書く（「読み込み中」「順番待ち」「開けませんでした（理由）」）
- **単位:** 数値と単位の間は、英字の単位なら半角空けする（`800 m`、`491 MB`）。大きい点数は「万点」「億点」
- **出典:** 点群かその画像を見せるページには、データ名、静岡県、入手元、CC BY 4.0 へのリンク、変換したことを書く

## Components

- **button-primary:** 主な操作にだけ使う。ホバーは下線、押すと1px下がる
- **button-text:** 文字だけのボタン。選択肢では、選んでいるものを白い文字とオレンジの下線、ほかを灰色の文字にする
- **point-screen:** 点群を映す面。WebGLかデータが使えないときは、トップは静止画、しくみの図は文章だけにする
- **file-map:** ファイル全体を1本の帯にし、読んだ位置をオレンジで塗る
- **点の図（`.lane`）:** 点1つを約10 KBとして、通信量を点の数で示す
- **表（`.t`）:** 罫線は行の下だけ。列の見出しはSRPだけオレンジ
- **focus:** 3pxのオレンジの枠、外側に3px（`viewer/cesium/` は2px）

## Do's and Don'ts

- オレンジは強調する場所に絞る。全面の帯に使わず、2つ目の強調色も作らない
- 色は変数を使い、ページに色の値を直接書かない（WebGLの色は、上の「Colors」の場所だけ）
- 画像は実データの描画を使い、どのデータかを `figcaption` か出典に書く
- ボタン、select、range は高さ44px以上にする
- 影、大きな角丸、アイコンの飾り、同じ形のカードの並びを使わない
- 文字と地の対比は WCAG AA（本文で4.5:1、大きな文字で3:1）を保つ
