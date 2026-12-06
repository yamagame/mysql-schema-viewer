import { normalizeType } from './lint';
import type { Column, ForeignKey, Index, Schema, Table } from './types';

export interface Change {
  kind: 'added' | 'removed' | 'changed';
  target: string;
  before?: string;
  after?: string;
}

export interface TableDiff {
  table: string;
  kind: Change['kind'];
  changes: Change[];
}

/** 手書きDDLと SHOW CREATE TABLE の表記ゆれを揃える */
function normalizeDefault(c: Column): string | undefined {
  const value = c.default;
  if (value === undefined || (c.nullable && value.toUpperCase() === 'NULL')) return undefined;
  if (/^'-?\d+(\.\d+)?'$/.test(value)) return value.slice(1, -1);
  return value.replace(/^current_timestamp/i, 'CURRENT_TIMESTAMP');
}

export function describeColumn(c: Column): string {
  const value = normalizeDefault(c);
  return [
    normalizeType(c.type),
    c.charset && `CHARACTER SET ${c.charset}`,
    c.collation && `COLLATE ${c.collation}`,
    c.generated && `AS (${c.generated})`,
    c.nullable ? 'NULL' : 'NOT NULL',
    value !== undefined && `DEFAULT ${value}`,
    c.onUpdate && `ON UPDATE ${c.onUpdate}`,
    c.autoIncrement && 'AUTO_INCREMENT',
    c.comment && `COMMENT '${c.comment}'`,
  ].filter(Boolean).join(' ');
}

const describeIndex = (i: Index) => `${i.kind} (${i.columns.join(', ')})`;
const describeFk = (f: ForeignKey) =>
  `(${f.columns.join(', ')}) → ${f.refTable}(${f.refColumns.join(', ')})` +
  (f.onDelete ? ` ON DELETE ${f.onDelete}` : '') +
  (f.onUpdate ? ` ON UPDATE ${f.onUpdate}` : '');

function compare<T extends { name: string }>(label: string, a: T[], b: T[], describe: (x: T) => string): Change[] {
  const before = new Map(a.map((x) => [x.name, describe(x)]));
  const after = new Map(b.map((x) => [x.name, describe(x)]));
  const changes: Change[] = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const [x, y] = [before.get(name), after.get(name)];
    if (x === y) continue;
    const kind = x === undefined ? 'added' : y === undefined ? 'removed' : 'changed';
    changes.push({ kind, target: `${label} ${name}`, before: x, after: y });
  }
  return changes;
}

const OPTION_KEYS = ['engine', 'charset', 'collation', 'comment'] as const;

/** engine などは省略時にサーバー既定値が入るため、両方に指定がある場合のみ比較する */
function options(t: Table, other: Table) {
  return OPTION_KEYS.filter((key) => key === 'comment' || (t[key] && other[key]))
    .map((key) => ({ name: key, value: t[key]?.replace(/^utf8(?=$|_)/i, 'utf8mb3') }))
    .filter((o) => o.value !== undefined);
}

export function diffSchemas(before: Schema, after: Schema): TableDiff[] {
  const a = new Map(before.tables.map((t) => [t.name, t]));
  const b = new Map(after.tables.map((t) => [t.name, t]));
  const result: TableDiff[] = [];
  for (const name of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const [x, y] = [a.get(name), b.get(name)];
    if (!x) result.push({ table: name, kind: 'added', changes: [] });
    else if (!y) result.push({ table: name, kind: 'removed', changes: [] });
    else {
      const changes = [
        ...compare('カラム', x.columns, y.columns, describeColumn),
        ...compare('インデックス', x.indexes, y.indexes, describeIndex),
        ...compare('外部キー', x.foreignKeys, y.foreignKeys, describeFk),
        ...compare('オプション', options(x, y), options(y, x), (o) => o.value!),
      ];
      if (changes.length) result.push({ table: name, kind: 'changed', changes });
    }
  }
  return result;
}
