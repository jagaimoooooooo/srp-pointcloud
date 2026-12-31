srp-convert：LAS / LAZ / COPC を .srp に変換する。形式の仕様は草案で、ツールの版の最初の2つの数字は、書き出す形式のいちばん新しい版（RGBがあれば0.10。無ければ、刻みの違うファイルをまとめると0.9、それ以外は0.8）

  srp-convert input.laz output.srp                 1つを変換
  srp-convert a.laz,b.laz merged.srp               1つの計測としてまとめる
  srp-convert 2019=old.laz 2024=new.laz city.srp   時期ごとのレイヤーにする
  srp-convert append city.srp 2026.laz             後から計測を足す
  srp-convert verify city.srp                      全レコードが元と同じか確かめる
  srp-convert restore city.srp out.las [番号]      1つの入力ファイルをLASに戻す（番号は入力の順に0から、既定は0）

引数なしで動かすと、指定できるものの一覧が出ます。
変換中は、出力先と同じ場所に一時フォルダーを作ります。空き容量は、展開した点の約2.5倍が必要です。
作り直すときは、できあがってから前のファイルと入れ替えるので、前のファイルの分の空きも要ります。
点の並び順は元のファイルと変わります。原本は消さないでください。

macOS：署名をしていないので、ブラウザで取ってきたものは最初に止められます。次のコマンドで外せます。
  xattr -d com.apple.quarantine srp-convert
Windows：署名をしていないので、警告が出ることがあります。

https://github.com/jagaimoooooooo/srp-pointcloud

使っているライブラリのライセンスは THIRD-PARTY-LICENSES.txt にあります。srp-convert 自体は MIT License です（LICENSE）。
