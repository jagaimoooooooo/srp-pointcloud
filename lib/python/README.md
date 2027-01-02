# Python SDK（試作）

[srp-convert](../rust/README.md) を Python から呼びます。Python 3.9以上で、ほかの依存はありません。変換、追記、検査、復元は `srp-convert` がします。点を配列で読み出す機能はありません。

## 入れ方

`srp-convert` を先に用意します。リポジトリの上で実行します。

```sh
npm run build:convert           # Rust の cargo が要る
pip install -e lib/python
```

`srp-convert` は、環境変数 `SRP_CONVERT`、`lib/rust/target/release/`、`PATH` の順に探します。`-e` を付けずに入れた場合、`lib/rust/target/release/` は探しません。

## 使い方

```python
import srp_convert as srp

srp.convert('survey.laz', 'survey.srp')
srp.convert({'2019': 'old.laz', '2024': ['a.laz', 'b.laz']}, 'city.srp')  # レイヤー名と、統合する入力
srp.append('city.srp', '2026.laz')

r = srp.verify('city.srp')                  # r.ok, r.points, r.nodes, r.parts, r.index_pages
srp.restore('city.srp', '2026.las', 2)      # 3つ目の入力だけを戻す。点の数が返る
```

- `verify` と `restore` は `threads` を取れます。`convert` と `append` の指定は、`overlap=False`、`box=(minx, miny, maxx, maxy)`、`page`、`threads`、`dump`、`stats=True` です。意味は [docs/tools.md](../../docs/tools.md) と同じです
- 失敗すると `srp.SrpError` になります。壊れたファイルの `verify` は、`ok=False` を返すか `SrpError` になります
- 途中の表示は出ません。終わってから、`srp-convert` の表示を文字列で返します
- 「,」を含むパスは、入力にできません

試験は `npm run build:convert` のあと `node scripts/py.mjs test/python_sdk.py` です（`npm test` にも入っています）。
