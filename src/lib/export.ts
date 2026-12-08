import type { Relation, Table } from './types';

export type CommentOf = (table: string, column: string, original?: string) => string | undefined;

export interface ExportInput {
  title: string;
  tables: Table[];
  relations: Relation[];
  comment: CommentOf;
}

const extra = (c: Table['columns'][number]) =>
  [c.autoIncrement && 'AUTO_INCREMENT', c.onUpdate && `ON UPDATE ${c.onUpdate}`, c.generated && `AS (${c.generated})`, c.collation]
    .filter(Boolean).join(' ');

const relatedTo = (rels: Relation[], t: Table) => rels.filter((r) => r.table === t.name || r.refTable === t.name);
const relText = (r: Relation) =>
  `${r.table}.${r.columns.join(', ')} → ${r.refTable}.${r.refColumns.join(', ')} (${r.inferred ? '推測' : '外部キー'})`;

const esc = (s = '') => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
const anchor = (name: string) => `t-${encodeURIComponent(name)}`;

/** 外部に依存しない単一ファイルのHTML */
export function toHtml({ title, tables, relations, comment }: ExportInput): string {
  const row = (cells: (string | undefined)[], th = false) =>
    `<tr>${cells.map((c) => (th ? `<th>${esc(c)}</th>` : `<td>${c ?? ''}</td>`)).join('')}</tr>`;
  const code = (s?: string) => (s ? `<code>${esc(s)}</code>` : '');

  const sections = tables.map((t) => {
    const rels = relatedTo(relations, t);
    return `<section id="${anchor(t.name)}">
<h2>${esc(t.name)}</h2>
<p class="muted">${esc([t.engine, t.charset, t.collation].filter(Boolean).join(' / '))}</p>
<p>${esc(comment(t.name, '', t.comment))}</p>
<h3>カラム</h3>
<table>${row(['名前', '型', 'NULL', 'デフォルト', 'その他', 'コメント'], true)}
${t.columns.map((c) => row([code(c.name), code(c.type), c.nullable ? '○' : '', code(c.default), esc(extra(c)), esc(comment(t.name, c.name, c.comment))])).join('\n')}</table>
<h3>インデックス</h3>
<table>${row(['名前', '種類', 'カラム'], true)}
${t.indexes.map((i) => row([code(i.name), esc(i.kind), code(i.columns.join(', '))])).join('\n')}</table>
<h3>リレーション</h3>
${rels.length ? `<ul>${rels.map((r) => `<li>${esc(relText(r))}</li>`).join('')}</ul>` : '<p class="muted">なし</p>'}
</section>`;
  });

  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{font:14px/1.6 system-ui,sans-serif;max-width:1000px;margin:0 auto;padding:24px;color:#222}
table{border-collapse:collapse;width:100%;margin-bottom:12px}th,td{border:1px solid #ccc;padding:4px 8px;text-align:left;vertical-align:top}
th{background:#f3f4f6}.muted{color:#666}section{margin-top:40px}code{font-family:ui-monospace,monospace}
</style></head><body>
<h1>${esc(title)}</h1>
<p class="muted">${tables.length}テーブル</p>
<ul>${tables.map((t) => `<li><a href="#${anchor(t.name)}">${esc(t.name)}</a> <span class="muted">${esc(comment(t.name, '', t.comment))}</span></li>`).join('')}</ul>
${sections.join('\n')}
</body></html>
`;
}

/** Confluence ウィキマークアップ (Bob Swift の CLI / アドオンが受け付ける形式) */
const cell = (s = '') => {
  const v = s.replace(/\r?\n/g, '\\\\ ').replace(/([|{}\[\]])/g, '\\$1');
  return v.trim() === '' ? ' ' : v;
};
const mono = (s?: string) => (s ? `{{${cell(s)}}}` : ' ');

export function toWiki({ title, tables, relations, comment }: ExportInput): string {
  const header = (...h: string[]) => `||${h.join('||')}||`;
  const row = (...c: string[]) => `|${c.join('|')}|`;
  const out = [`h1. ${cell(title)}`, '', `${tables.length}テーブル`, ''];
  for (const t of tables) {
    const rels = relatedTo(relations, t);
    out.push(`h2. ${cell(t.name)}`, '');
    const meta = [t.engine, t.charset, t.collation].filter(Boolean).join(' / ');
    if (meta) out.push(`_${cell(meta)}_`, '');
    const tc = comment(t.name, '', t.comment);
    if (tc) out.push(cell(tc), '');
    out.push('h3. カラム', header('名前', '型', 'NULL', 'デフォルト', 'その他', 'コメント'));
    for (const c of t.columns) {
      out.push(row(mono(c.name), mono(c.type), c.nullable ? '○' : ' ', mono(c.default), cell(extra(c)), cell(comment(t.name, c.name, c.comment))));
    }
    out.push('', 'h3. インデックス', header('名前', '種類', 'カラム'));
    for (const i of t.indexes) out.push(row(mono(i.name), i.kind, mono(i.columns.join(', '))));
    out.push('', 'h3. リレーション');
    if (rels.length) for (const r of rels) out.push(`* ${cell(relText(r))}`);
    else out.push('なし');
    out.push('');
  }
  return out.join('\n');
}
