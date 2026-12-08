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

## 推測リレーション

外部キーが定義されていない関係を、カラム名とテーブル名の一致から推測します (実装は `src/lib/relations.ts`)。
ER図では破線で表示し、「推測リレーションを表示」のチェックで切り替えられます。
設計チェックでは「外部キー未定義 (推測)」として報告し、参照列にインデックスがない場合も指摘します。

各テーブルのカラムを次の手順で判定します。

1. 名前が `_id` / `_ID` / `Id` で終わるカラムを対象にします。外部キーを定義済みのカラム (複合外部キーの列を含む) は除きます。
2. 接尾辞を除いた部分を単語に分けます。camelCase は区切って小文字にします (`createdByUserId` → `created`, `by`, `user`)。
3. 参照先テーブルを探します。
   - 残りが `parent` だけの場合は、自テーブルを参照先にします (`categories.parent_id` → `categories`)。
   - それ以外は、前の単語を1つずつ落としながら探し、最初に見つかったテーブルを採用します
     (`created_by_user_id`: `created_by_user` → `by_user` → `user`)。
   - 各段階で、そのままの名前、`s` / `es` を付けた名前、末尾の `y` を `ies` にした名前を照合します (大文字小文字は区別しません)。
4. 参照先の主キーが単一列でない場合と、自テーブル参照で対象カラムが主キーの一部である場合は除きます。

名前だけで判定するため、次の点に注意してください。

- `userID` や `user_code` のように接尾辞が合わないカラムは検出しません。
- 不規則な複数形 (`person_id` → `people`) や、接頭辞の付いたテーブル (`user_id` → `m_users`) は検出しません。
- 型は比較しません。また `external_user_id` のような外部システムのIDも `users` に結び付くことがあります。

## エクスポート (静的サイト)

ヘッダーの「静的サイトをZIPでダウンロード」で、表示中のスキーマ (編集したコメントを反映) を GitHub Pages / GitLab Pages に置ける静的ファイル一式のZIPとして保存できます。

```
index.html            エントリ
viewer.js / .css      ビューア本体 (アプリと同じ画面・ER図。差分比較とコメント編集を除く)
data/meta.csv         タイトル・最初に表示するテーブル・解析時の警告
data/tables.csv       テーブル
data/columns.csv      カラム
data/indexes.csv      インデックス (1カラム1行)
data/foreign_keys.csv 外部キー (1カラム1行)
data/comments.csv     編集したコメント (table,column,comment)
.nojekyll
```

展開してそのまま公開してください。ビューアーは読み込み時にデータを取得して画面を組み立てるため、
`file://` では開けません。ローカルで確認するなら展開先で `npx serve` などを使います。
URLに `?table=テーブル名` を付けると、そのテーブルのページを開きます (例: `index.html?table=users`)。
テーブルを選択するとURLも切り替わります。アプリ本体ではスキーマを読み込んだ後に反映されます。

ビューア本体は `npm run build:viewer` で `public/viewer/` に生成されます (`npm run dev` / `npm run build` が自動で行います)。

### CLIで生成する

画面を開かずに、DDLから同じZIPを生成できます。
ビルド済みのビューアーを同梱するため、初回とビューアーのソースを更新した後は、先に `npm run build:viewer` を実行してください
(`npm run dev` の起動中は自動で更新されるので不要です)。

```sh
npm run export -- sample/before.sql -o site.zip
mysqldump --no-data DB名 | npm run export -- - --title DB名   # 標準入力から読み込む
```

| オプション | 内容 |
| --- | --- |
| `-o`, `--output` | 出力するZIP (既定: `<タイトル>.zip`) |
| `--title` | ページのタイトル (既定: 入力ファイル名。標準入力の場合は `schema`) |
| `--table` | 最初に表示するテーブル |
| `--comments` | コメントを差し替えるCSV ([フォーマット](#commentscsv-のフォーマット)) |

画面で編集してSQLiteに保存したコメントは反映しません。反映する場合は `--comments` で指定してください。

### comments.csv のフォーマット

`data/comments.csv` は、次の形式のプレーンテキストのCSVです。

```csv
table,column,comment
users,,ユーザー
users,email,"ログインに使うメールアドレス
仕様: https://example.com/spec"
users,name,"表示名, ""ニックネーム"" も可"
```

| 列 | 内容 |
| --- | --- |
| `table` | テーブル名 |
| `column` | カラム名。テーブルコメントの場合は空 |
| `comment` | コメント。スキーマの元のコメントより優先して表示する |

- 文字コードは UTF-8 (BOMなし)、改行は LF です (読み込みは CRLF も可)。
- 1行目はヘッダーです (読み込み時は読み飛ばします)。
- カンマ・ダブルクォート・改行を含む値はダブルクォートで囲み、値の中の `"` は `""` と書きます (RFC 4180)。
- 出力されるのは編集したコメントだけです。

公開するコメントを差し替える場合は、ZIPを展開したフォルダの `data/comments.csv` を直接編集してください。

### スキーマ定義のCSV

`data/` 以下のスキーマ定義も、すべて UTF-8 のプレーンテキストのCSV (1行目がヘッダー) で、書き出し・読み込みの規則は `comments.csv` と同じです。

| ファイル | 列 |
| --- | --- |
| `meta.csv` | `key,value`。`title` / `selected` (最初に表示するテーブル) / `warning` (解析できなかった箇所。複数行可) |
| `tables.csv` | `table,engine,charset,collation,comment` |
| `columns.csv` | `table,name,type,nullable,default,autoIncrement,generated,onUpdate,charset,collation,comment` (テーブルごとに定義順。`nullable` / `autoIncrement` は `true` / `false`) |
| `indexes.csv` | `table,no,name,kind,column` (`no` はテーブル内の通し番号。複数カラムのインデックスは同じ `no` で複数行) |
| `foreign_keys.csv` | `table,no,name,column,refTable,refColumn,onDelete,onUpdate` (複数カラムの外部キーは同じ `no` で複数行) |

## コメントの編集

テーブル詳細のコメント横の「編集」から、テーブル・カラムのコメントを編集できます。
コメントは複数行に対応しています (Enter で改行、Ctrl+Enter / Cmd+Enter で保存、Esc で取消)。
コメント中の `http://` / `https://` のURLはリンクになり、クリックすると新しいタブで開きます。
編集内容は接続先のDBには反映せず、ローカルの SQLite (`data/comments.db`、`COMMENTS_DB` で変更可) にだけ保存され、
同じスキーマ (ファイル名または `DB名 @ ホスト:ポート`) を開いたときに元のコメントより優先して表示されます。
空にして保存すると元のコメントに戻ります。Node.js 22.5 以上が必要です (組み込みの `node:sqlite` を使用)。

### comments.csv の取り込み

ヘッダーの「コメントCSVを取り込む」で、[comments.csv](#commentscsv-のフォーマット) を開いているスキーマのコメントとして
ローカルのSQLite (`data/comments.db`) に取り込めます。公開中のサイトで差し替えたコメントを、アプリに戻す用途を想定しています。

- 取り込む前に件数を確認できます (取り込み / うち上書き / 変更なし / 空のコメント / スキーマにないテーブル・カラム)。
- 現在の表示と同じ内容の行、空のコメントの行、現在のスキーマにないテーブル・カラムの行は取り込みません。
- 保存済みの編集コメントと重なる行は、CSVの内容で上書きします。同じテーブル・カラムが複数行あれば後の行を採用します。
- 保存は1回の処理でまとめて行い、途中で失敗した場合は1件も反映しません。
- 1行目が `table,column,comment` でないCSVは受け付けません (BOM付き・CRLFは可)。

APIは `127.0.0.1` でのみ待ち受けます。認証はないため、外部に公開しないでください。
ビュー、トリガー、プロシージャは解析対象外です。

## テスト

```sh
npm test
```
