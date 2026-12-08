import dagre from '@dagrejs/dagre';
import type { Issue } from './lint';
import { primaryKey } from './relations';
import type { Relation, Table } from './types';

export type CommentOf = (table: string, column: string, original?: string) => string | undefined;

export interface ExportInput {
  title: string;
  tables: Table[];
  relations: Relation[];
  comment: CommentOf;
  issues: Issue[];
  warnings: string[];
  /** 最初に表示するテーブル名 */
  selected?: string;
}

const extra = (c: Table['columns'][number]) =>
  [c.autoIncrement && 'AUTO_INCREMENT', c.onUpdate && `ON UPDATE ${c.onUpdate}`, c.generated && `AS (${c.generated})`, c.collation]
    .filter(Boolean).join(' ');

const relatedTo = (rels: Relation[], t: Table) => rels.filter((r) => r.table === t.name || r.refTable === t.name);
const relText = (r: Relation) =>
  `${r.table}.${r.columns.join(', ')} → ${r.refTable}.${r.refColumns.join(', ')} (${r.inferred ? '推測' : '外部キー'})`;

const esc = (s = '') => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

const SEVERITY = { error: 'エラー', warning: '警告', info: '情報' };
const ER_WIDTH = 260;

/** ER図のSVG。レイアウトはエクスポート時に確定させる (アプリと同じ dagre の設定) */
function erSvg(tables: Table[], rels: Relation[], keysOnly: boolean): string {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: 'LR', nodesep: 30, ranksep: 100 });
  graph.setDefaultEdgeLabel(() => ({}));
  const index = new Map(tables.map((t, i) => [t.name, i]));
  const visible = rels.filter((r) => index.has(r.table) && index.has(r.refTable));
  const cards = tables.map((t) => {
    const pk = primaryKey(t);
    const fk = new Set(visible.filter((r) => r.table === t.name).flatMap((r) => r.columns));
    const columns = t.columns
      .map((c) => ({ name: c.name, type: c.type, key: pk.includes(c.name) ? 'PK' : fk.has(c.name) ? 'FK' : '' }))
      .filter((c) => !keysOnly || c.key);
    graph.setNode(t.name, { width: ER_WIDTH, height: 34 + columns.length * 22 });
    return { t, columns };
  });
  visible.forEach((r, i) => graph.setEdge(r.refTable, r.table, {}, String(i)));
  dagre.layout(graph);
  const { width = 0, height = 0 } = graph.graph();
  const M = 20;

  const edges = visible.map((r, i) => {
    let pts = graph.edge(r.refTable, r.table, String(i)).points as { x: number; y: number }[];
    if (r.table === r.refTable) {
      // 自己参照は dagre の経路が不自然になるため、ノードの右側に小さな輪を描く
      const n = graph.node(r.table);
      const x = n.x + n.width / 2;
      const y = n.y - n.height / 2 + 17;
      pts = [{ x, y }, { x: x + 30, y }, { x: x + 30, y: y + 24 }, { x, y: y + 24 }];
    }
    const mid = pts[Math.floor(pts.length / 2)];
    return `<g class="er-edge${r.inferred ? ' inferred' : ''}" data-a="${index.get(r.refTable)}" data-b="${index.get(r.table)}">
<path d="M${pts.map((p) => `${p.x + M},${p.y + M}`).join(' L')}" fill="none" stroke="currentColor" ${r.inferred ? 'stroke-dasharray="6 4"' : ''} marker-start="url(#arrow)"/>
<text x="${mid.x + M}" y="${mid.y + M - 4}" font-size="11" text-anchor="middle" fill="currentColor">${esc(r.columns.join(', '))}</text></g>`;
  });
  const nodes = cards.map(({ t, columns }, i) => {
    const p = graph.node(t.name);
    const x = p.x - p.width / 2 + M;
    const y = p.y - p.height / 2 + M;
    return `<g class="er-node" data-i="${i}" transform="translate(${x},${y})">
<rect width="${p.width}" height="${p.height}" rx="6" class="er-box"/>
<path d="M0,32 V6 a6,6 0 0 1 6,-6 H${p.width - 6} a6,6 0 0 1 6,6 V32 Z" class="er-head"/>
<text x="8" y="21" font-weight="700" font-size="13">${esc(t.name)}</text>
${columns.map((c, j) => `<text y="${44 + j * 22}" font-size="12"><tspan x="8" class="er-key">${c.key}</tspan><tspan x="30">${esc(c.name)}</tspan><tspan x="${p.width - 8}" text-anchor="end" class="muted">${esc(c.type.split('(')[0])}</tspan></text>`).join('')}
</g>`;
  });
  return `<svg class="er-svg ${keysOnly ? 'keys' : 'full'}" width="${width + M * 2}" height="${height + M * 2}" xmlns="http://www.w3.org/2000/svg">
<defs><marker id="arrow-${keysOnly ? 'k' : 'f'}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
${edges.join('\n').replaceAll('url(#arrow)', `url(#arrow-${keysOnly ? 'k' : 'f'})`)}
${nodes.join('\n')}
</svg>`;
}

const CSS = `
:root{color-scheme:light dark;--bg:light-dark(#fff,#16181d);--panel:light-dark(#f5f6f8,#1f222a);--text:light-dark(#1c1e22,#e6e8ec);--muted:light-dark(#666c78,#9aa1ae);--line:light-dark(#d9dce2,#353a45);--accent:light-dark(#1d5fd1,#7aa7ff);font-family:system-ui,sans-serif;font-size:14px}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text)}
button,input{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:5px 10px}button{cursor:pointer}
button.active{border-color:var(--accent);color:var(--accent);font-weight:600}button.link{border:0;padding:0;background:none;color:var(--accent)}
code{font-family:ui-monospace,monospace;font-size:13px}.muted{color:var(--muted)}
.app{display:grid;grid-template:auto 1fr/240px 1fr;height:100vh}
header{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:8px 16px;border-bottom:1px solid var(--line)}
header nav{margin-right:auto;display:flex;gap:4px}
aside{display:flex;flex-direction:column;min-height:0;padding:8px;background:var(--panel);border-right:1px solid var(--line)}
aside ul{list-style:none;margin:8px 0 0;padding:0;overflow:auto}
aside li button{width:100%;text-align:left;border-color:transparent;background:none;overflow:hidden;text-overflow:ellipsis}
aside li button.active{border-color:var(--accent)}aside li[hidden]{display:none}
.app>main{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:auto}
.detail{padding:8px 20px 40px}[hidden]{display:none!important}
table{border-collapse:collapse;width:100%}th,td{border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}th{background:var(--panel);white-space:nowrap}
.badge{display:inline-block;padding:0 6px;border:1px solid currentColor;border-radius:4px;font-size:12px;white-space:nowrap}
.badge.error{color:light-dark(#b3261e,#ff8a80)}.badge.warning{color:light-dark(#8a5a00,#ffc861)}.badge.info{color:var(--muted)}
.er{flex:1;display:flex;flex-direction:column;min-height:400px}.er-toolbar{display:flex;gap:16px;padding:8px 16px;border-bottom:1px solid var(--line)}
.er-canvas{flex:1;min-height:0;overflow:auto}.er-svg{color:var(--muted)}.er-svg text{fill:var(--text)}.er-svg .muted{fill:var(--muted)}.er-svg .er-key{fill:var(--accent);font-weight:700}
.er-box{fill:var(--bg);stroke:var(--line)}.er-head{fill:var(--panel)}.er-node{cursor:pointer}.er-node.selected .er-box{stroke:var(--accent);stroke-width:2}
.er-edge text{fill:var(--text)}.er-edge path{stroke:var(--muted)}
.no-inferred .inferred{display:none}.er-svg[hidden]{display:none}
@media print{.app{display:block;height:auto}aside,header nav,.er-toolbar{display:none}[data-pane]{display:block!important}}
`;

const SCRIPT = `
(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  let view = 'tables', sel = 0;
  const show = () => {
    $$('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== view));
    $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('[data-detail]').forEach((d) => (d.hidden = view !== 'tables' || +d.dataset.detail !== sel));
    $$('aside [data-i]').forEach((b) => b.classList.toggle('active', +b.dataset.i === sel));
    $$('.er-node').forEach((n) => n.classList.toggle('selected', +n.dataset.i === sel));
    const keys = document.getElementById('keys').checked;
    $$('.er-svg').forEach((s) => s.toggleAttribute('hidden', s.classList.contains('keys') !== keys));
    const focus = document.getElementById('focus').checked;
    const near = new Set([sel]);
    $$('.er-edge').forEach((e) => { if (+e.dataset.a === sel) near.add(+e.dataset.b); if (+e.dataset.b === sel) near.add(+e.dataset.a); });
    $$('.er-node').forEach((n) => (n.style.display = focus && !near.has(+n.dataset.i) ? 'none' : ''));
    $$('.er-edge').forEach((e) => (e.style.display = focus && !(+e.dataset.a === sel || +e.dataset.b === sel) ? 'none' : ''));
    document.body.classList.toggle('no-inferred', !document.getElementById('inferred').checked);
  };
  const open = (i) => { sel = i; view = 'tables'; show(); };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-view],[data-open],aside [data-i],.er-node');
    if (!t) return;
    if (t.dataset.view) { view = t.dataset.view; show(); }
    else if (t.dataset.open) open(+t.dataset.open);
    else if (t.classList.contains('er-node')) { sel = +t.dataset.i; show(); }
    else open(+t.dataset.i);
  });
  ['keys', 'focus', 'inferred'].forEach((id) => document.getElementById(id).addEventListener('change', show));
  document.getElementById('q').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    $$('aside li').forEach((li) => (li.hidden = !li.dataset.search.includes(q)));
  });
  show();
})();
`;

/** アプリと同じ見た目・操作 (検索、タブ、ER図、設計チェック) を持つ単一ファイルのHTML */
export function toHtml({ title, tables, relations, comment, issues, warnings, selected }: ExportInput): string {
  const index = new Map(tables.map((t, i) => [t.name, i]));
  const row = (cells: (string | undefined)[], th = false, cls = '') =>
    `<tr${cls ? ` class="${cls}"` : ''}>${cells.map((c) => (th ? `<th>${esc(c)}</th>` : `<td>${c ?? ''}</td>`)).join('')}</tr>`;
  const code = (s?: string) => (s ? `<code>${esc(s)}</code>` : '');
  const link = (name: string) =>
    index.has(name) ? `<button class="link" data-open="${index.get(name)}">${esc(name)}</button>` : esc(name);
  const first = Math.max(0, index.get(selected ?? '') ?? 0);

  const details = tables.map((t, i) => {
    const rels = relatedTo(relations, t);
    return `<div class="detail" data-pane="tables" data-detail="${i}">
<h2>${esc(t.name)}</h2>
<p class="muted">${esc([t.engine, t.charset, t.collation].filter(Boolean).join(' / '))}</p>
<p>コメント: ${esc(comment(t.name, '', t.comment))}</p>
<h3>カラム</h3>
<table><thead>${row(['名前', '型', 'NULL', 'デフォルト', 'その他', 'コメント'], true)}</thead><tbody>
${t.columns.map((c) => row([code(c.name), code(c.type), c.nullable ? '○' : '', code(c.default), esc(extra(c)), esc(comment(t.name, c.name, c.comment))])).join('\n')}</tbody></table>
<h3>インデックス</h3>
<table><thead>${row(['名前', '種類', 'カラム'], true)}</thead><tbody>
${t.indexes.map((x) => row([code(x.name), esc(x.kind), code(x.columns.join(', '))])).join('\n')}</tbody></table>
<h3>リレーション</h3>
${rels.length === 0 ? '<p class="muted">なし</p>' : `<table><thead>${row(['参照元', '参照先', '根拠'], true)}</thead><tbody>
${rels.map((r) => row([`${link(r.table)}.${code(r.columns.join(', '))}`, `${link(r.refTable)}.${code(r.refColumns.join(', '))}`, r.inferred ? '推測' : '外部キー'], false, r.inferred ? 'inferred' : '')).join('\n')}</tbody></table>`}
</div>`;
  });

  const lintPane = `<div class="detail" data-pane="lint"><h2>設計チェック</h2>
${issues.length === 0 ? '<p>問題は見つかりませんでした。</p>' : `<table><thead>${row(['重要度', 'テーブル', '項目', '内容'], true)}</thead><tbody>
${issues.map((x) => row([`<span class="badge ${x.severity}">${SEVERITY[x.severity]}</span>`, link(x.table), esc(x.rule), esc(x.message)])).join('\n')}</tbody></table>`}</div>`;

  const keysDefault = tables.length > 15;
  const body = `<div class="app">
<header>
<strong>MySQL Schema Viewer</strong>
<span class="muted">${esc(title)} (${tables.length}テーブル)</span>
<nav><button data-view="tables">テーブル</button><button data-view="er">ER図</button><button data-view="lint">チェック (${issues.length})</button></nav>
<label><input type="checkbox" id="inferred" checked> 推測リレーションを表示</label>
</header>
<aside>
<input type="search" id="q" placeholder="テーブル・カラムを検索">
<ul>${tables.map((t, i) => `<li data-search="${esc([t.name, ...t.columns.map((c) => c.name)].join(' ').toLowerCase())}"><button data-i="${i}" title="${esc(comment(t.name, '', t.comment))}">${esc(t.name)}</button></li>`).join('')}</ul>
</aside>
<main>
${warnings.length ? `<details><summary>解析できなかった箇所があります (${warnings.length})</summary><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}
${details.join('\n')}
<div class="er" data-pane="er">
<div class="er-toolbar">
<label><input type="checkbox" id="keys"${keysDefault ? ' checked' : ''}> キー列のみ</label>
<label><input type="checkbox" id="focus"> 選択テーブルの周辺のみ</label>
<span class="muted">実線: 外部キー / 破線: 推測</span>
</div>
<div class="er-canvas">${erSvg(tables, relations, false)}${erSvg(tables, relations, true)}</div>
</div>
${lintPane}
</main>
</div>`;

  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${CSS}</style></head><body>
${body}
<script>var __first=${first};${SCRIPT.replace("let view = 'tables', sel = 0;", "let view = 'tables', sel = __first;")}</script>
</body></html>
`;
}

/** Confluence ウィキマークアップ (Bob Swift の CLI / アドオンが受け付ける形式) */
const cell = (s = '') => {
  const v = s.replace(/\r?\n/g, '\\\\ ').replace(/([|{}\[\]])/g, '\\$1');
  return v.trim() === '' ? ' ' : v;
};
const mono = (s?: string) => (s ? `{{${cell(s)}}}` : ' ');

export function toWiki({ title, tables, relations, comment, issues }: ExportInput): string {
  const header = (...h: string[]) => `||${h.join('||')}||`;
  const row = (...c: string[]) => `|${c.join('|')}|`;
  const out = [`h1. ${cell(title)}`, '', `${tables.length}テーブル`, '', '{toc:maxLevel=2}', ''];
  out.push('h2. 設計チェック', '');
  if (issues.length === 0) out.push('問題は見つかりませんでした。', '');
  else {
    out.push(header('重要度', 'テーブル', '項目', '内容'));
    for (const x of issues) out.push(row(SEVERITY[x.severity], mono(x.table), cell(x.rule), cell(x.message)));
    out.push('');
  }
  for (const t of tables) {
    const rels = relatedTo(relations, t);
    out.push(`h2. ${cell(t.name)}`, '');
    const meta = [t.engine, t.charset, t.collation].filter(Boolean).join(' / ');
    if (meta) out.push(`_${cell(meta)}_`, '');
    const tc = comment(t.name, '', t.comment);
    if (tc) out.push(`コメント: ${cell(tc)}`, '');
    out.push('h3. カラム', header('名前', '型', 'NULL', 'デフォルト', 'その他', 'コメント'));
    for (const c of t.columns) {
      out.push(row(mono(c.name), mono(c.type), c.nullable ? '○' : ' ', mono(c.default), cell(extra(c)), cell(comment(t.name, c.name, c.comment))));
    }
    out.push('', 'h3. インデックス', header('名前', '種類', 'カラム'));
    for (const i of t.indexes) out.push(row(mono(i.name), i.kind, mono(i.columns.join(', '))));
    out.push('', 'h3. リレーション');
    if (rels.length) {
      out.push(header('参照元', '参照先', '根拠'));
      for (const r of rels) {
        out.push(row(mono(`${r.table}.${r.columns.join(', ')}`), mono(`${r.refTable}.${r.refColumns.join(', ')}`), r.inferred ? '推測' : '外部キー'));
      }
    } else out.push('なし');
    out.push('');
  }
  return out.join('\n');
}
