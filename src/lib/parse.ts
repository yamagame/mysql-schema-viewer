import { tokenize, type Token } from './tokenize';
import type { Column, ForeignKey, Index, IndexKind, Schema, Table } from './types';

class Cursor {
  pos = 0;
  constructor(readonly tokens: Token[], readonly sql: string) {}

  peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }
  next(): Token | undefined {
    return this.tokens[this.pos++];
  }
  get done() {
    return this.pos >= this.tokens.length;
  }
  is(word: string, offset = 0) {
    const t = this.peek(offset);
    return !!t && (t.type === 'word' || t.type === 'punct') && t.value.toUpperCase() === word;
  }
  eat(...words: string[]) {
    if (!words.every((w, i) => this.is(w, i))) return false;
    this.pos += words.length;
    return true;
  }
  name(): string {
    let value = this.next()?.value ?? '';
    while (this.eat('.')) value = this.next()?.value ?? ''; // db.table
    return value;
  }
  /** 現在位置の ( ... ) を読み、中身のトークンを返す */
  group(): Token[] {
    if (!this.eat('(')) return [];
    const start = this.pos;
    let depth = 1;
    while (!this.done) {
      const t = this.next()!;
      if (t.type !== 'punct') continue;
      if (t.value === '(') depth++;
      if (t.value === ')' && --depth === 0) return this.tokens.slice(start, this.pos - 1);
    }
    return this.tokens.slice(start);
  }
  text(tokens: Token[]): string {
    return tokens.length ? this.sql.slice(tokens[0].start, tokens[tokens.length - 1].end) : '';
  }
  sub(tokens: Token[]) {
    return new Cursor(tokens, this.sql);
  }
}

function split(tokens: Token[], separator: string): Token[][] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const t of tokens) {
    if (t.type === 'punct') {
      if (t.value === '(') depth++;
      if (t.value === ')') depth--;
      if (t.value === separator && depth === 0) {
        parts.push([]);
        continue;
      }
    }
    parts[parts.length - 1].push(t);
  }
  return parts.filter((p) => p.length);
}

function keyParts(c: Cursor): string[] {
  return split(c.group(), ',').map((part) => {
    const p = c.sub(part);
    if (p.is('(')) return `(${p.text(p.group())})`;
    const name = p.next()!.value;
    return p.is('(') ? `${name}(${p.text(p.group())})` : name;
  });
}

function referenceAction(c: Cursor): string {
  if (c.eat('SET', 'NULL')) return 'SET NULL';
  if (c.eat('SET', 'DEFAULT')) return 'SET DEFAULT';
  if (c.eat('NO', 'ACTION')) return 'NO ACTION';
  return c.next()?.value.toUpperCase() ?? '';
}

/** テーブル定義の要素がキー・制約なら取り込んで true */
function constraint(c: Cursor, table: Table): boolean {
  let symbol: string | undefined;
  if (c.eat('CONSTRAINT')) {
    if (!['PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK'].some((w) => c.is(w))) symbol = c.name();
  }
  const addIndex = (kind: IndexKind) => {
    let name = symbol;
    if (!c.is('(') && !c.is('USING')) name = c.name();
    if (c.eat('USING')) c.next();
    const columns = keyParts(c);
    const index: Index = { name: kind === 'PRIMARY' ? 'PRIMARY' : (name ?? columns[0]), kind, columns };
    table.indexes.push(index);
    if (kind === 'PRIMARY') {
      for (const col of table.columns) if (columns.includes(col.name)) col.nullable = false;
    }
  };

  if (c.eat('PRIMARY', 'KEY')) addIndex('PRIMARY');
  else if (c.eat('UNIQUE')) {
    if (!c.eat('KEY')) c.eat('INDEX');
    addIndex('UNIQUE');
  } else if (c.eat('FULLTEXT') || c.is('SPATIAL')) {
    const kind = c.eat('SPATIAL') ? 'SPATIAL' : 'FULLTEXT';
    if (!c.eat('KEY')) c.eat('INDEX');
    addIndex(kind);
  } else if (c.eat('KEY') || c.eat('INDEX')) addIndex('INDEX');
  else if (c.eat('FOREIGN', 'KEY')) {
    const indexName = c.is('(') ? undefined : c.name();
    const columns = keyParts(c);
    if (!c.eat('REFERENCES')) return true;
    const fk: ForeignKey = {
      name: symbol ?? indexName ?? `fk_${table.name}_${columns.join('_')}`,
      columns,
      refTable: c.name(),
      refColumns: keyParts(c),
    };
    while (!c.done) {
      if (c.eat('ON', 'DELETE')) fk.onDelete = referenceAction(c);
      else if (c.eat('ON', 'UPDATE')) fk.onUpdate = referenceAction(c);
      else c.next();
    }
    table.foreignKeys.push(fk);
  } else if (!c.eat('CHECK')) return false;
  return true;
}

/** DEFAULT などの値: リテラル、関数呼び出し、(式)、-1、b'0' */
function value(c: Cursor): string {
  const start = c.pos;
  if (c.is('(')) c.group();
  else {
    if (c.is('-') || c.is('+')) c.next();
    const first = c.next();
    if (first?.type === 'word') {
      if (c.peek()?.type === 'string' && c.peek()!.start === first.end) c.next();
      else if (c.is('(')) c.group();
    }
    while (c.eat('.')) c.next();
  }
  return c.text(c.tokens.slice(start, c.pos));
}

function column(c: Cursor, table: Table) {
  const name = c.next()!.value;
  let type = (c.next()?.value ?? '').toLowerCase();
  if (type === 'double' && c.eat('PRECISION')) type = 'double';
  if (c.is('(')) {
    type += `(${split(c.group(), ',').map((p) => c.text(p)).join(',')})`;
  }
  const col: Column = { name, type, nullable: true, autoIncrement: false };
  table.columns.push(col);

  while (!c.done) {
    if (c.eat('UNSIGNED')) col.type += ' unsigned';
    else if (c.eat('ZEROFILL')) col.type += ' zerofill';
    else if (c.eat('NOT', 'NULL')) col.nullable = false;
    else if (c.eat('NULL')) col.nullable = true;
    else if (c.eat('DEFAULT')) col.default = value(c);
    else if (c.eat('ON', 'UPDATE')) col.onUpdate = value(c);
    else if (c.eat('AUTO_INCREMENT')) col.autoIncrement = true;
    else if (c.eat('COMMENT')) col.comment = c.next()?.value;
    else if (c.eat('CHARACTER', 'SET') || c.eat('CHARSET')) col.charset = c.next()?.value;
    else if (c.eat('COLLATE')) col.collation = c.next()?.value;
    else if (c.eat('PRIMARY', 'KEY') || c.eat('KEY')) {
      col.nullable = false;
      table.indexes.push({ name: 'PRIMARY', kind: 'PRIMARY', columns: [name] });
    } else if (c.eat('UNIQUE')) {
      c.eat('KEY');
      table.indexes.push({ name, kind: 'UNIQUE', columns: [name] });
    } else if (c.eat('AS')) col.generated = c.text(c.group());
    else if (c.is('(')) c.group();
    else c.next();
  }
}

function tableOptions(c: Cursor, table: Table) {
  while (!c.done) {
    if (c.eat('ENGINE')) {
      c.eat('=');
      table.engine = c.next()?.value;
    } else if (c.eat('CHARSET') || c.eat('CHARACTER', 'SET')) {
      c.eat('=');
      table.charset = c.next()?.value;
    } else if (c.eat('COLLATE')) {
      c.eat('=');
      table.collation = c.next()?.value;
    } else if (c.eat('COMMENT')) {
      c.eat('=');
      table.comment = c.next()?.value;
    } else if (c.is('(')) c.group(); // PARTITION定義内のCOMMENT等は無視
    else c.next();
  }
}

export function parseSchema(sql: string): Schema {
  // DELIMITERで囲まれたトリガーやプロシージャは対象外
  const body = sql.replace(/^DELIMITER[ \t]+(?!;[ \t]*$)\S+[\s\S]*?^DELIMITER[ \t]+;[ \t]*$/gim, '');
  const tables = new Map<string, Table>();
  const warnings: string[] = [];

  for (const statement of split(tokenize(body), ';')) {
    const c = new Cursor(statement, body);
    if (c.eat('CREATE')) {
      c.eat('TEMPORARY');
      if (c.eat('TABLE')) {
        c.eat('IF', 'NOT', 'EXISTS');
        const name = c.name();
        if (c.eat('LIKE') || (c.is('(') && c.is('LIKE', 1) && c.eat('('))) {
          c.eat('LIKE');
          const source = tables.get(c.name());
          if (source) tables.set(name, { ...structuredClone(source), name, foreignKeys: [] });
          else warnings.push(`${name}: LIKE の参照元が見つかりません`);
          continue;
        }
        if (!c.is('(')) {
          warnings.push(`${name}: カラム定義のない CREATE TABLE は解析できません`);
          continue;
        }
        const table: Table = { name, columns: [], indexes: [], foreignKeys: [] };
        for (const item of split(c.group(), ',')) {
          const def = c.sub(item);
          if (!constraint(def, table)) column(def, table);
        }
        tableOptions(c, table);
        tables.set(name, table);
      } else {
        const kind: IndexKind = c.eat('UNIQUE') ? 'UNIQUE' : c.eat('FULLTEXT') ? 'FULLTEXT' : c.eat('SPATIAL') ? 'SPATIAL' : 'INDEX';
        if (!c.eat('INDEX')) continue;
        const name = c.name();
        if (c.eat('USING')) c.next();
        if (!c.eat('ON')) continue;
        const target = c.name();
        const table = tables.get(target);
        if (table) table.indexes.push({ name, kind, columns: keyParts(c) });
        else warnings.push(`${name}: テーブル ${target} が見つかりません`);
      }
    } else if (c.eat('ALTER', 'TABLE')) {
      const name = c.name();
      const table = tables.get(name);
      if (!table) {
        warnings.push(`ALTER TABLE ${name}: テーブルが見つかりません`);
        continue;
      }
      for (const clause of split(c.tokens.slice(c.pos), ',')) {
        const a = c.sub(clause);
        if (a.eat('ADD')) {
          if (!constraint(a, table)) {
            a.eat('COLUMN');
            column(a, table);
          }
        } else if (!a.is('DISABLE') && !a.is('ENABLE')) {
          warnings.push(`ALTER TABLE ${name}: 未対応の句です (${a.text(clause).slice(0, 60)})`);
        }
      }
    }
  }
  return { tables: [...tables.values()], warnings };
}
