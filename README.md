# MySQL Schema Viewer

MySQLのスキーマを解析して表示するローカル用Webアプリです。

- テーブル・カラム・インデックスの一覧と検索
- ER図 (外部キーは実線、命名から推測した関係は破線)
- 設計チェック (主キーなし、冗長インデックス、型の不一致など)
- 2つのスキーマの差分比較

## 使い方

```sh
npm install
npm run dev      # http://127.0.0.1:5173
```

ビルドして1プロセスで動かす場合:

```sh
npm run build && npm start   # http://127.0.0.1:8787
```

読み込み方法は次の2つです。試す場合は `sample/before.sql` と `sample/after.sql` を使えます。

- DDL: `mysqldump --no-data DB名 > schema.sql` の出力、または CREATE TABLE 文
- DB接続: ローカルのAPIサーバーが `SHOW CREATE TABLE` で取得 (認証情報は保存しません)

APIは `127.0.0.1` でのみ待ち受けます。認証はないため、外部に公開しないでください。
ビュー、トリガー、プロシージャは解析対象外です。

## テスト

```sh
npm test
```
