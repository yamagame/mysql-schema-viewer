import { parseCsv } from './csv';
import type { Schema } from './types';

export interface CommentRow {
  table: string;
  /** テーブルコメントは空文字 */
  column: string;
  comment: string;
}

export interface ImportPlan {
  /** 取り込む行 (現在の表示と異なるものだけ) */
  rows: CommentRow[];
  /** そのうち、既に保存済みの編集コメントを上書きする件数 */
  overwrite: number;
  /** 現在のスキーマにないテーブル・カラムの行 (取り込まない) */
  unknown: CommentRow[];
  /** 空のコメントなど、取り込み対象外の行数 */
  ignored: number;
  /** 現在の表示と同じ内容で、取り込む必要がない行数 */
  unchanged: number;
}

const HEADER = ['table', 'column', 'comment'];

/**
 * comments.csv (table,column,comment) を、現在のスキーマに対して取り込む内容に整理する。
 * `overrides` は保存済みの編集コメント (キー: `テーブル\0カラム`)。CSVの形式が違うときは例外を投げる。
 */
export function planImport(csv: string, schema: Schema, overrides: Record<string, string>): ImportPlan {
  const [head, ...data] = parseCsv(csv.replace(/^﻿/, ''));
  if (!head || HEADER.some((h, i) => head[i]?.trim() !== h)) {
    throw new Error('1行目が table,column,comment のCSVを選択してください');
  }
  const tables = new Map(schema.tables.map((t) => [t.name, t]));
  const plan: ImportPlan = { rows: [], overwrite: 0, unknown: [], ignored: 0, unchanged: 0 };
  const seen = new Map<string, number>();

  for (const [table = '', column = '', comment = ''] of data) {
    if (table === '' && column === '' && comment === '') continue; // 空行
    const t = tables.get(table);
    if (!t) { plan.unknown.push({ table, column, comment }); continue; }
    if (column !== '' && !t.columns.some((c) => c.name === column)) { plan.unknown.push({ table, column, comment }); continue; }
    if (comment.trim() === '') { plan.ignored++; continue; }

    const key = `${table}\0${column}`;
    // 同じテーブル・カラムが複数あれば、後の行を採用する
    const prev = seen.get(key);
    if (prev !== undefined) plan.rows[prev] = { table, column, comment };
    else {
      seen.set(key, plan.rows.length);
      plan.rows.push({ table, column, comment });
    }
  }

  // 現在の表示と同じ内容の行は取り込まない
  plan.rows = plan.rows.filter((r) => {
    const t = tables.get(r.table)!;
    const original = r.column === '' ? t.comment : t.columns.find((c) => c.name === r.column)?.comment;
    const current = overrides[`${r.table}\0${r.column}`] ?? original ?? '';
    if (current === r.comment.trim()) { plan.unchanged++; return false; }
    if (`${r.table}\0${r.column}` in overrides) plan.overwrite++;
    return true;
  });
  plan.rows = plan.rows.map((r) => ({ ...r, comment: r.comment.trim() }));
  return plan;
}
