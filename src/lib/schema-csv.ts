import { parseCsv, toCsv } from './csv';
import type { Column, ForeignKey, Index, IndexKind, Schema, Table } from './types';

/** 静的サイトに同梱するスキーマ定義のCSV。キーはファイル名 (data/ 以下) */
export type SchemaCsv = Record<(typeof SCHEMA_FILES)[number], string>;

export const SCHEMA_FILES = ['meta.csv', 'tables.csv', 'columns.csv', 'indexes.csv', 'foreign_keys.csv'] as const;

export interface SchemaMeta {
  title: string;
  /** 最初に表示するテーブル (空なら先頭) */
  selected: string;
}

const flag = (v: boolean) => (v ? 'true' : 'false');
const opt = (v: string | undefined) => (v === '' ? undefined : v);
/** 1行目のヘッダーと、空行を除いたデータ行 */
const rows = (text: string) => parseCsv(text).slice(1).filter((r) => r.length > 1 || r[0] !== '');

/**
 * スキーマを人が読める複数のCSVにする。
 * インデックスと外部キーは、複数カラムを 1カラム 1行で表し、`no` (テーブル内の通し番号) でまとめる。
 */
export function schemaToCsv(schema: Schema, meta: SchemaMeta): SchemaCsv {
  const tables: string[][] = [['table', 'engine', 'charset', 'collation', 'comment']];
  const columns: string[][] = [['table', 'name', 'type', 'nullable', 'default', 'autoIncrement', 'generated', 'onUpdate', 'charset', 'collation', 'comment']];
  const indexes: string[][] = [['table', 'no', 'name', 'kind', 'column']];
  const foreignKeys: string[][] = [['table', 'no', 'name', 'column', 'refTable', 'refColumn', 'onDelete', 'onUpdate']];

  for (const t of schema.tables) {
    tables.push([t.name, t.engine ?? '', t.charset ?? '', t.collation ?? '', t.comment ?? '']);
    for (const c of t.columns) {
      columns.push([t.name, c.name, c.type, flag(c.nullable), c.default ?? '', flag(c.autoIncrement), c.generated ?? '',
        c.onUpdate ?? '', c.charset ?? '', c.collation ?? '', c.comment ?? '']);
    }
    t.indexes.forEach((i, n) => i.columns.forEach((col) => indexes.push([t.name, String(n + 1), i.name, i.kind, col])));
    t.foreignKeys.forEach((fk, n) => fk.columns.forEach((col, k) => foreignKeys.push([
      t.name, String(n + 1), fk.name, col, fk.refTable, fk.refColumns[k] ?? '', fk.onDelete ?? '', fk.onUpdate ?? '',
    ])));
  }
  return {
    'meta.csv': toCsv([['key', 'value'], ['title', meta.title], ['selected', meta.selected], ...schema.warnings.map((w) => ['warning', w])]),
    'tables.csv': toCsv(tables),
    'columns.csv': toCsv(columns),
    'indexes.csv': toCsv(indexes),
    'foreign_keys.csv': toCsv(foreignKeys),
  };
}

export function schemaFromCsv(files: SchemaCsv): { meta: SchemaMeta; schema: Schema } {
  const meta: SchemaMeta = { title: '', selected: '' };
  const warnings: string[] = [];
  for (const [key, value = ''] of rows(files['meta.csv'])) {
    if (key === 'title' || key === 'selected') meta[key] = value;
    else if (key === 'warning') warnings.push(value);
  }

  const byName = new Map<string, Table>();
  const tables: Table[] = [];
  for (const [name, engine, charset, collation, comment] of rows(files['tables.csv'])) {
    const t: Table = {
      name, columns: [], indexes: [], foreignKeys: [],
      engine: opt(engine), charset: opt(charset), collation: opt(collation), comment: opt(comment),
    };
    byName.set(name, t);
    tables.push(t);
  }
  for (const [table, name, type, nullable, def, auto, generated, onUpdate, charset, collation, comment] of rows(files['columns.csv'])) {
    const column: Column = {
      name, type, nullable: nullable === 'true', default: opt(def), autoIncrement: auto === 'true', generated: opt(generated),
      onUpdate: opt(onUpdate), charset: opt(charset), collation: opt(collation), comment: opt(comment),
    };
    byName.get(table)?.columns.push(column);
  }
  const numbered = new Map<string, Index | ForeignKey>();
  for (const [table, no, name, kind, column] of rows(files['indexes.csv'])) {
    const t = byName.get(table);
    if (!t) continue;
    let index = numbered.get(`i\0${table}\0${no}`) as Index | undefined;
    if (!index) {
      index = { name, kind: kind as IndexKind, columns: [] };
      numbered.set(`i\0${table}\0${no}`, index);
      t.indexes.push(index);
    }
    index.columns.push(column);
  }
  for (const [table, no, name, column, refTable, refColumn, onDelete, onUpdate] of rows(files['foreign_keys.csv'])) {
    const t = byName.get(table);
    if (!t) continue;
    let fk = numbered.get(`f\0${table}\0${no}`) as ForeignKey | undefined;
    if (!fk) {
      fk = { name, columns: [], refTable, refColumns: [], onDelete: opt(onDelete), onUpdate: opt(onUpdate) };
      numbered.set(`f\0${table}\0${no}`, fk);
      t.foreignKeys.push(fk);
    }
    fk.columns.push(column);
    fk.refColumns.push(refColumn);
  }
  return { meta, schema: { tables, warnings } };
}
