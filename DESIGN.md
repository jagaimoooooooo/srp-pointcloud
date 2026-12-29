---
version: alpha
name: SRP
description: 点群形式SRPの紹介サイトとデモ。測量図の紙と紺の地に、路面標示の朱色を1つだけ使う。
colors:
  primary: "oklch(68% 0.19 43)"
  on-primary: "oklch(20% 0.04 43)"
  deep: "oklch(19% 0.032 243)"
  deep-2: "oklch(26% 0.034 243)"
  on-deep: "oklch(95% 0.008 235)"
  mute-deep: "oklch(77% 0.018 238)"
  rule-deep: "oklch(40% 0.03 243)"
  cool: "oklch(70% 0.035 238)"
  cool-2: "oklch(58% 0.03 238)"
  light:
    paper: "oklch(96.8% 0.006 235)"
    sheet: "oklch(93.6% 0.009 235)"
    ink: "oklch(24% 0.035 245)"
    mute: "oklch(45% 0.03 242)"
    rule: "oklch(84% 0.014 238)"
    mark-ink: "oklch(51% 0.165 38)"
  dark:
    paper: "oklch(20% 0.025 245)"
    sheet: "oklch(25% 0.028 245)"
    ink: "oklch(94% 0.008 235)"
    mute: "oklch(76% 0.02 238)"
    rule: "oklch(37% 0.03 243)"
    mark-ink: "oklch(74% 0.16 48)"
typography:
  headline-display:
    fontFamily: Zen Kaku Gothic New
    fontSize: 66px
    fontWeight: 900
    lineHeight: 1.18
    letterSpacing: 0em
  headline-lg:
    fontFamily: Zen Kaku Gothic New
    fontSize: 46px
    fontWeight: 900
    lineHeight: 1.25
  headline-sm:
    fontFamily: Zen Kaku Gothic New
    fontSize: 19px
    fontWeight: 900
    lineHeight: 1.5
  body-md:
    fontFamily: Zen Kaku Gothic New
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.75
    fontFeature: '"palt" 0'
  body-sm:
    fontFamily: Zen Kaku Gothic New
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.5
  label-md:
    fontFamily: Zen Kaku Gothic New
    fontSize: 16px
    fontWeight: 700
    lineHeight: 1.3
  caption:
    fontFamily: Zen Kaku Gothic New
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.6
  code:
    fontFamily: ui-monospace
    fontSize: 15px
    fontWeight: 500
    lineHeight: 1.6
rounded:
  none: 0px
  sm: 4px
spacing:
  s1: 4px
  s2: 8px
  s3: 12px
  s4: 16px
  s5: 24px
  s6: 32px
  s7: 48px
  s8: 72px
  s9: 120px
  page-max: 1240px
omitted:
  - section: motion
    reason: 装飾の動きは使わない
components:
  button:
    backgroundColor: transparent
    textColor: inherit
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    padding: 8px 24px
    height: 48px
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
  select:
    backgroundColor: "{colors.deep-2}"
    textColor: "{colors.on-deep}"
    rounded: "{rounded.sm}"
    height: 48px
  demo-screen:
    backgroundColor: "{colors.deep}"
    textColor: "{colors.on-deep}"
    rounded: "{rounded.sm}"
  floating-panel:
    backgroundColor: "color-mix(in oklch, oklch(19% 0.032 243) 90%, transparent)"
    textColor: "{colors.on-deep}"
    rounded: "{rounded.sm}"
    padding: 12px 16px
  file-map:
    backgroundColor: "{colors.deep-2}"
    textColor: "{colors.primary}"
    height: 26px
  file-map-demo:
    backgroundColor: "{colors.deep-2}"
    textColor: "{colors.primary}"
    height: 18px
---

# SRPのデザイン

対象は `viewer/`（紹介サイト、デモ、`viewer/cesium/`）です。`examples/` は `lib/` の使い方を示す最小の画面なので、対象にしません。実装の値は各HTMLのCSSにあり、変えるときは両方を直します。

## Overview

測量図と路面標示が下地です。明るい紙色の地に文章を置き、点群を映す画面は濃紺にします。主役は実データの描画と、その下の「ファイルのどこを読んだか」を示す帯です。飾りのための絵、影、グラデーションは足しません。Hallmarkの指針（AIらしい定型表現を避ける）にも合わせます。

## Colors

色は `oklch()` で書き、CSSの変数名はトークン名と同じです（`primary` だけ `--mark`、`on-primary` は `--on-mark`）。

- **朱（primary）:** ただ1つの強調色。主な操作、SRPを表す棒と帯、フォーカスの枠に使う。明暗で変わる地の上の文字には `mark-ink` を使う
- **紺（deep、deep-2）:** 点群の画面とその操作部、フッター。端末の明暗にかかわらず暗いまま
- **紙（paper、sheet）と墨（ink、mute、rule）:** 文章の地と文字。端末の設定に合わせて明暗を切り替える（`light-dark()`。`data-theme` で固定もできる）
- **青灰（cool、cool-2）:** 比較相手（3D Tiles、COPC）の棒と帯。SRPより目立たせない

点群の画面の地の色は、`deep` のほかに `viewer/webgl.html` の `data-ground`（描画の地）と `scripts/figures.py`（図の地）にも値があります。`deep` を変えるときは一緒に直します。

CesiumJSのページの地球の色（`#2b3a47`）と分類色は、`viewer/cesium/index.html` の値を正とします。地図とデータの色なので、画面の色には使いません。

## Typography

書体は Zen Kaku Gothic New（400、500、700、900）で、代わりはヒラギノ角ゴ、游ゴシックです。`viewer/cesium/` はWebフォントを読まず、端末の書体で14px / 1.6にします。

- 見出しは900（`viewer/cesium/` の `h1` は太さを指定せず700）。`headline-display` は `clamp(38px, 5.4vw, 66px)`、`headline-lg` は `clamp(30px, 4vw, 46px)`
- 本文は `p` の幅を34emまでにする（注記の `.terms` は46em、デモの `#info` は制限なし）
- 数字は `tabular-nums`。並べて比べる値の桁がそろう
- コードは `ui-monospace`、代わりは SFMono-Regular、Consolas
- 日本語の見出しは、語の途中で折れないように `span` で区切る

## Layout

- 中央寄せで最大 `page-max`。左右の余白は `max(16px, 3.2vw)`
- 余白は `s1`〜`s9`。560px以下では `s8` を48px、`s9` を72pxに詰める
- 文章と図の2列（`.hero`、`.two`、`.end`、`#bars`）は820px以下、フッターは700px以下で1列にする。比較デモは560px以下で形式を縦に並べる
- 横スクロールを出さない。幅1280と390で確かめる

## Elevation & Depth

影は使いません。区切りは、地の色の違い（paper、sheet、deep）と1pxの罫線（rule）で示します。点群に重ねる `floating-panel`（90%の紺）と `viewer/cesium/` の出典欄（85%の紺）は、下を少し透かします。

## Shapes

角丸は4pxだけです。棒グラフ、帯、区画の区切りは角を丸めません。

## Motion & Micro-interaction

装飾の動きは付けません。押したボタンが1px下がり、ページ内リンクは滑らかに移動します。`prefers-reduced-motion` では、滑らかな移動やアニメーションを止めます。

## Voice & Content Strategy

- **調子:** 本文は、です・ます。短く、事実だけを書く。感嘆符と宣伝の言い回しは使わない
- **数字:** 測った値だけを、条件と一緒に書く。劣る点も隠さない
- **用語:** 「塊」「段」「索引」「精密座標」「区画」。形式名は SRP、COPC、3D Tiles
- **ボタンとリンク:** 押すと起こることを動詞で書く（「デモを動かす」「仕様を読む」「計測する」）
- **待ちと失敗:** 何をしているか、何が失敗したかを書く（「点群を開いています」「属性を読めませんでした（理由）」）
- **単位:** 数値と単位の間は、英字の単位なら半角空けする（`800 m`、`491 MB`）。大きい点数は「万点」「億点」

## Components

- **button:** 地は透明、文字色は周りから継ぐ。1pxの枠（紙の地では `ink`、紺の地では `mute-deep`）、高さ48px（コピーのボタンは44px）。ホバーは下線、無効は不透明度0.6。`button-primary` は1つの画面で主な操作にだけ使う
- **select と range:** 高さ48px（`viewer/cesium/` の select は44px）。range の色は朱
- **demo-screen:** 点群の画面と画像の地。下に `file-map` を付けられる。比較デモの帯は高さ18px（560px以下は12px）
- **file-map:** ファイル全体を1本の帯にし、読んだ位置を、SRPは朱、比較相手は `cool` と `cool-2` で塗る
- **表と比較の棒:** 罫線は行の上だけ。SRPの行は太字と朱で示す
- **focus:** 3pxの朱の枠、外側に3px（`viewer/cesium/` は2px）。明暗で変わる地の上では `mark-ink`、紺の地（デモと足もと）の上では `mark` にして、地との対比を3:1以上にする

## Do's and Don'ts

- 朱は強調する場所に絞る。2つ目の強調色を足さない
- 色は変数を使い、ページに直接の色を足さない
- 画像は実データの描画を使い、どのデータかを `figcaption` か出典に書く
- ボタン、select、range は高さ44px以上にする
- 影、グラデーション、大きな角丸、アイコンの飾り、同じ形のカードの並びを使わない
- 文字と地の対比は WCAG AA（本文で4.5:1）を保つ
