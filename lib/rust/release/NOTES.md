LAS / LAZ / COPC を `.srp`（SRP 0.8、仕様は草案）に変換する、コマンドラインのツールです。Node.jsは要りません。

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
```

- どれも、合成した点群で、全レコードが元に戻ることと、出力がOSによらず同じことを確かめてあります。Intel用のmacOS版は、Appleシリコンの上のRosettaで試験しています
- 署名はしていません。macOSでは、最初に `xattr -d com.apple.quarantine srp-convert` が要ります。Windowsでは警告が出ることがあります
- 検査とLASへの復元には、リポジトリのNode.jsのツールを使います
- 使っているライブラリのライセンスは、同梱の `THIRD-PARTY-LICENSES.txt` にあります。このツール自体のライセンスは未定です
