import type { Relation, Schema, Table } from './types';

export const primaryKey = (t: Table) => t.indexes.find((i) => i.kind === 'PRIMARY')?.columns ?? [];

function plurals(base: string): string[] {
  const list = [base, `${base}s`, `${base}es`];
  if (base.endsWith('y')) list.push(`${base.slice(0, -1)}ies`);
  return list;
}

/** user_id / userId のような命名から、外部キー未定義の関係を推測する */
function infer(schema: Schema): Relation[] {
  const byName = new Map(schema.tables.map((t) => [t.name.toLowerCase(), t]));
  const result: Relation[] = [];

  for (const table of schema.tables) {
    const declared = new Set(table.foreignKeys.flatMap((fk) => fk.columns));
    const pk = primaryKey(table);
    for (const col of table.columns) {
      const match = col.name.match(/^(.+?)(?:_id|_ID|Id)$/);
      if (!match || declared.has(col.name)) continue;
      const words = match[1].replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_');

      let target: Table | undefined;
      if (words.join('_') === 'parent') target = table;
      // created_by_user_id → by_user → user のように前の語を落としながら探す
      for (let i = 0; !target && i < words.length; i++) {
        target = plurals(words.slice(i).join('_')).map((n) => byName.get(n)).find(Boolean);
      }
      if (!target) continue;
      const refPk = primaryKey(target);
      if (refPk.length !== 1) continue;
      if (target === table && pk.includes(col.name)) continue;
      result.push({ table: table.name, columns: [col.name], refTable: target.name, refColumns: refPk, inferred: true });
    }
  }
  return result;
}

export function relations(schema: Schema, withInferred = true): Relation[] {
  const declared = schema.tables.flatMap((t) =>
    t.foreignKeys.map((fk) => ({
      table: t.name, columns: fk.columns, refTable: fk.refTable, refColumns: fk.refColumns, inferred: false,
    })),
  );
  return withInferred ? [...declared, ...infer(schema)] : declared;
}
