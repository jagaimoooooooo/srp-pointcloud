LAS / LAZ / COPC を `.srp` に変換する、コマンドラインのツールです。形式の仕様は草案で、ツールの版の最初の2つの数字は、書き出す形式の版です。書き出すファイルはいつも版0.10で、版0.9までのビューワーでは開けません。版0.8と0.9のファイルの検査、復元、追記もできますが、追記した後のファイルは、版0.9までのビューワーでは開けなくなります。Node.jsは要りません。

**0.10.1で直したこと：** 同じ位置に約2万点より多く集まった点群を変換すると、0.10.0は異常終了していました。0.10.1は変換でき、全レコードが元に戻ります。この場合のファイルの検査、復元にも0.10.1を使ってください。色付きだと、0.10.0は壊れたファイルと判定します。ほかの入力の出力は0.10.0と同じです。

| OS | ファイル |
| --- | --- |
| Windows（x64） | `srp-convert-windows-x64.zip` |
| macOS（Appleシリコン） | `srp-convert-macos-arm64.tar.gz` |
| macOS（Intel） | `srp-convert-macos-x64.tar.gz` |
| Linux（x64、glibc 2.17以降） | `srp-convert-linux-x64.tar.gz` |
| Linux（arm64、glibc 2.17以降） | `srp-convert-linux-arm64.tar.gz` |

```sh
srp-convert input.laz output.srp
srp-convert append city.srp 2026.laz   # 後から計測を足す
srp-convert verify city.srp            # 全レコードが元と同じか確かめる
srp-convert restore city.srp out.las   # LASに戻す
```

- どれも、合成した点群で、全レコードが元に戻ることと、出力がOSによらず同じことを確かめてあります。Intel用のmacOS版は、Appleシリコンの上のRosettaで試験しています
- 署名はしていません。macOSでは、最初に `xattr -d com.apple.quarantine srp-convert` が要ります。Windowsでは警告が出ることがあります
- 使っているライブラリのライセンスは、同梱の `THIRD-PARTY-LICENSES.txt` にあります。このツール自体は MIT License で、条文は同梱の `LICENSE` にあります
