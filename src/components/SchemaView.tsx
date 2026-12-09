import { useMemo, useState, type ReactNode } from 'react';
import { DiffView } from './DiffView';
import { ErDiagram } from './ErDiagram';
import type { Source } from './SourceLoader';
import { TableDetail } from './TableDetail';
import { lint, type Issue } from '../lib/lint';
import { relations } from '../lib/relations';
import type { Relation, Table } from '../lib/types';

const VIEWS = { tables: 'テーブル', er: 'ER図', lint: 'チェック', diff: '差分比較' };
const SEVERITY = { error: 'エラー', warning: '警告', info: '情報' };

export type CommentFn = (table: string, column: string, original?: string) => string | undefined;

export interface SchemaViewContext {
  tables: Table[];
  relations: Relation[];
  issues: Issue[];
  selected: string;
}

/** スキーマの閲覧画面。アプリと、エクスポートした静的ビューアーで共用する */
export function SchemaView({ source, comment, onComment, headerActions, diff = false, initialSelected }: {
  source: Source;
  comment: CommentFn;
  /** 指定しないとコメントは読み取り専用になる */
  onComment?: (table: string, column: string, comment: string) => Promise<void>;
  headerActions?: (ctx: SchemaViewContext) => ReactNode;
  /** 差分比較タブを表示する */
  diff?: boolean;
  initialSelected?: string;
}) {
  const sorted = useMemo(() => [...source.schema.tables].sort((a, b) => a.name.localeCompare(b.name)), [source]);
  const [other, setOther] = useState<Source | null>(null);
  const [view, setView] = useState<keyof typeof VIEWS>('tables');
  // URLの ?table= で指定されたテーブルを優先して開く
  const [selected, setSelected] = useState(() => {
    const names = [new URLSearchParams(location.search).get('table'), initialSelected];
    return names.find((n) => sorted.some((t) => t.name === n)) ?? sorted[0]?.name ?? '';
  });
  const [query, setQuery] = useState('');
  const [inferred, setInferred] = useState(true);

  const rels = useMemo(() => relations(source.schema, inferred), [source, inferred]);
  const issues = useMemo(() => lint(source.schema), [source]);
  const tabs = (Object.keys(VIEWS) as (keyof typeof VIEWS)[]).filter((v) => diff || v !== 'diff');

  const tables = sorted;
  const table = tables.find((t) => t.name === selected);
  const q = query.toLowerCase();
  const hit = (text?: string) => !!text && text.toLowerCase().includes(q);
  // テーブル名・カラム名に加え、テーブル/カラムのコメント(編集済みを含む)も検索対象にする
  const matched = tables.filter(
    (t) =>
      hit(t.name) || hit(comment(t.name, '', t.comment)) ||
      t.columns.some((c) => hit(c.name) || hit(comment(t.name, c.name, c.comment))),
  );
  const [asideWidth, setAsideWidth] = useState(() => Number(localStorage.getItem('asideWidth')) || 240);
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => setAsideWidth(Math.min(800, Math.max(120, ev.clientX)));
    const up = (ev: PointerEvent) => {
      localStorage.setItem('asideWidth', String(Math.min(800, Math.max(120, ev.clientX))));
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  // 選択したテーブルをURLに反映し、そのまま共有できるようにする
  const select = (name: string) => {
    setSelected(name);
    const url = new URL(location.href);
    url.searchParams.set('table', name);
    history.replaceState(history.state, '', url);
  };
  const open = (name: string) => {
    if (!tables.some((t) => t.name === name)) return;
    select(name);
    setView('tables');
  };

  return (
    <div className="app" style={{ gridTemplateColumns: `${asideWidth}px 1fr` }}>
      <header>
        <strong>MySQL Schema Viewer</strong>
        <span className="muted">{source.label} ({tables.length}テーブル)</span>
        <nav className="tabs">
          {tabs.map((v) => (
            <button key={v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>
              {VIEWS[v]}{v === 'lint' && ` (${issues.length})`}
            </button>
          ))}
        </nav>
        <label><input type="checkbox" checked={inferred} onChange={(e) => setInferred(e.target.checked)} /> 推測リレーションを表示</label>
        {headerActions?.({ tables, relations: rels, issues, selected })}
      </header>
      <aside>
        <input type="search" placeholder="テーブル・カラム・コメントを検索" value={query} onChange={(e) => setQuery(e.target.value)} />
        <ul>
          {matched.map((t) => (
            <li key={t.name}>
              <button
                className={t.name === selected ? 'active' : ''}
                title={comment(t.name, '', t.comment)}
                onClick={() => (view === 'er' ? select(t.name) : open(t.name))}
              >
                {t.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="resizer" onPointerDown={startResize} role="separator" aria-orientation="vertical" />
      </aside>
      <main>
        {source.schema.warnings.length > 0 && (
          <details className="warnings">
            <summary>解析できなかった箇所があります ({source.schema.warnings.length})</summary>
            <ul>{source.schema.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </details>
        )}
        {view === 'tables' && table && <TableDetail table={table} relations={rels} onSelect={open} comment={comment} onComment={onComment} />}
        {view === 'er' && <ErDiagram tables={tables} relations={rels} selected={selected} onSelect={select} />}
        {view === 'lint' && (
          <div className="detail">
            <h2>設計チェック</h2>
            {issues.length === 0 ? <p>問題は見つかりませんでした。</p> : (
              <table>
                <thead><tr><th>重要度</th><th>テーブル</th><th>項目</th><th>内容</th></tr></thead>
                <tbody>
                  {issues.map((issue, i) => (
                    <tr key={i}>
                      <td><span className={`badge ${issue.severity}`}>{SEVERITY[issue.severity]}</span></td>
                      <td><button className="link" onClick={() => open(issue.table)}>{issue.table}</button></td>
                      <td>{issue.rule}</td>
                      <td>{issue.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {diff && view === 'diff' && <DiffView base={source} other={other} setOther={setOther} />}
      </main>
    </div>
  );
}
