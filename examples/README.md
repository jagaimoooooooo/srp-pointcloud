# 使用例

`lib/` を自分のコードから使う小さな例です。点群はGitに入れません。

## cesium/

配布されているままのCesiumJSで、SRPを表示します。部品の説明は [lib/cesium/README.md](../lib/cesium/README.md) にあります。

```sh
npm install
gh release download shizuoka-data-v0.8.1 --dir viewer --pattern shizuoka-08ND8704.srp   # 版0.8の見本。今の版は npm run convert で自分のLAZから作る
npm run example:cesium
```

`http://localhost:8080/examples/cesium/` を開きます。点をクリックすると、元の座標と属性が出ます。

| 指定 | 内容 |
| --- | --- |
| `?srp=ファイル` | 表示するファイル。このページからの相対パスかURL |
| `&zone=8` | 平面直角座標系の番号 |
| `&geoid=42` | ジオイド高（m）。省くと静岡駅付近のおよその値 |
| `&class` | 分類で色分けする |
