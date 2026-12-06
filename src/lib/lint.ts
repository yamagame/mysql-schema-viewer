import { primaryKey, relations } from './relations';
import type { Column, Index, Schema, Table } from './types';

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  table: string;
  rule: string;
  message: string;
}

/** int(11) と int のような表示幅の違いを無視した型 */
export const normalizeType = (type: string) =>
  type.replace(/^(tinyint(?!\(1\))|smallint|mediumint|int|bigint)\(\d+\)/, '$1').replace(/^integer/, 'int').replace(/^year\(4\)/, 'year');

const covers = (longer: Index, shorter: Index) => shorter.columns.every((c, i) => longer.columns[i] === c);

function redundantIndexes(table: Table, add: (rule: string, message: string) => void) {
  const btree = table.indexes.filter((i) => i.kind === 'PRIMARY' || i.kind === 'UNIQUE' || i.kind === 'INDEX');
  btree.forEach((a, ai) => {
    if (a.kind === 'PRIMARY') return;
    const other = btree.find((b, bi) => {
      if (ai === bi || !covers(b, a)) return false;
      const same = a.columns.length === b.columns.length;
      // 一意制約は、同じ列構成の一意インデックスがある場合のみ冗長
      if (a.kind === 'UNIQUE') return same && b.kind !== 'INDEX' && (b.kind === 'PRIMARY' || bi < ai);
      return !same || b.kind !== 'INDEX' || bi < ai;
    });
    if (other) add('冗長なインデックス', `${a.name} (${a.columns.join(', ')}) は ${other.name} でカバーされています`);
  });
}

export function lint(schema: Schema): Issue[] {
  const issues: Issue[] = [];
  const tables = new Map(schema.tables.map((t) => [t.name, t]));

  for (const table of schema.tables) {
    const add = (severity: Severity, rule: string, message: string) =>
      issues.push({ severity, table: table.name, rule, message });

    if (primaryKey(table).length === 0) add('error', '主キーなし', '主キーが定義されていません');
    redundantIndexes(table, (rule, message) => add('warning', rule, message));
    if (table.engine && table.engine.toLowerCase() !== 'innodb') {
      add('warning', 'ストレージエンジン', `${table.engine} は外部キーやトランザクションに対応しない場合があります`);
    }
    if (/^utf8(mb3)?$/i.test(table.charset ?? '')) {
      add('warning', '文字セット', `${table.charset} は4バイト文字を保存できません (utf8mb4 を推奨)`);
    }
    for (const col of table.columns) {
      if (/^(float|double|real)/.test(col.type) && /price|amount|cost|fee|total|balance|金額/i.test(col.name)) {
        add('warning', '金額に浮動小数点', `${col.name} が ${col.type} です (DECIMAL を推奨)`);
      }
    }
  }

  for (const rel of relations(schema)) {
    const table = tables.get(rel.table)!;
    const target = tables.get(rel.refTable);
    const add = (severity: Severity, rule: string, message: string) =>
      issues.push({ severity, table: rel.table, rule, message });
    const label = `${rel.columns.join(', ')} → ${rel.refTable}.${rel.refColumns.join(', ')}`;

    if (!target) {
      add('warning', '参照先なし', `${label}: 参照先テーブルがスキーマにありません`);
      continue;
    }
    rel.columns.forEach((name, i) => {
      const from = table.columns.find((c) => c.name === name);
      const to = target.columns.find((c) => c.name === rel.refColumns[i]);
      if (!from || !to) return;
      const diff = (pick: (c: Column, t: Table) => string | undefined) => {
        const [a, b] = [pick(from, table), pick(to, target)];
        return a && b && a !== b ? `${a} と ${b}` : undefined;
      };
      const type = diff((c) => normalizeType(c.type));
      if (type) add('warning', '型の不一致', `${label}: ${type}`);
      else if (/char|text|enum/.test(from.type)) {
        const collation = diff((c, t) => c.collation ?? t.collation);
        if (collation) add('warning', '照合順序の不一致', `${label}: ${collation}`);
      }
    });
    if (rel.inferred) {
      add('info', '外部キー未定義 (推測)', `${label} の関係がありそうです`);
      if (!table.indexes.some((i) => i.columns[0] === rel.columns[0])) {
        add('warning', 'インデックスなし', `${rel.columns[0]} は参照列と推測されますがインデックスがありません`);
      }
    }
  }
  const order: Severity[] = ['error', 'warning', 'info'];
  return issues.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || a.table.localeCompare(b.table));
}
