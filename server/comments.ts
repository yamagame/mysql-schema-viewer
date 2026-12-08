import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface CommentRow {
  table: string;
  /** テーブルコメントは空文字 */
  column: string;
  comment: string;
}

/** DBには書き込まず、ローカルのSQLiteにだけコメントを保存する */
export function openCommentStore(path = process.env.COMMENTS_DB || 'data/comments.db') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS comments (
    source TEXT NOT NULL,
    table_name TEXT NOT NULL,
    column_name TEXT NOT NULL DEFAULT '',
    comment TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (source, table_name, column_name)
  )`);
  const list = db.prepare(
    'SELECT table_name AS "table", column_name AS "column", comment FROM comments WHERE source = ?',
  );
  const upsert = db.prepare(`INSERT INTO comments (source, table_name, column_name, comment) VALUES (?, ?, ?, ?)
    ON CONFLICT(source, table_name, column_name) DO UPDATE SET comment = excluded.comment, updated_at = CURRENT_TIMESTAMP`);
  const remove = db.prepare('DELETE FROM comments WHERE source = ? AND table_name = ? AND column_name = ?');
  return {
    list: (source: string) => list.all(source) as unknown as CommentRow[],
    set(source: string, table: string, column: string, comment: string) {
      if (comment === '') remove.run(source, table, column);
      else upsert.run(source, table, column, comment);
    },
    /** まとめて保存する。途中で失敗したら1件も反映しない */
    setMany(source: string, rows: CommentRow[]) {
      db.exec('BEGIN');
      try {
        for (const r of rows) {
          if (r.comment === '') remove.run(source, r.table, r.column);
          else upsert.run(source, r.table, r.column, r.comment);
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
