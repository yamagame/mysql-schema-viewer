import { useCallback, useEffect, useMemo, useState } from 'react';
import { DiffView } from './components/DiffView';
import { ErDiagram } from './components/ErDiagram';
import { SourceLoader, type Source } from './components/SourceLoader';
import { TableDetail } from './components/TableDetail';
import { toHtml, toWiki } from './lib/export';
import { lint } from './lib/lint';
import { relations } from './lib/relations';

const VIEWS = { tables: 'テーブル', er: 'ER図', lint: 'チェック', diff: '差分比較' };
const SEVERITY = { error: 'エラー', warning: '警告', info: '情報' };

export function App() {
  const [source, setSource] = useState<Source | null>(null);
  const [other, setOther] = useState<Source | null>(null);
  const [view, setView] = useState<keyof typeof VIEWS>('tables');
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [inferred, setInferred] = useState(true);

  // ローカルSQLiteに保存した編集済みコメント (キー: テーブル\0カラム)
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const sourceLabel = source?.label;
  useEffect(() => {
    setOverrides({});
    if (sourceLabel === undefined) return;
    let stale = false;
    fetch(`/api/comments?source=${encodeURIComponent(sourceLabel)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: { table: string; column: string; comment: string }[]) => {
        if (!stale) setOverrides(Object.fromEntries(rows.map((r) => [`${r.table}\0${r.column}`, r.comment])));
      })
      .catch(() => {});
    return () => { stale = true; };
  }, [sourceLabel]);
  const comment = useCallback(
    (table: string, column: string, original?: string) => overrides[`${table}\0${column}`] ?? original,
    [overrides],
  );
  const saveComment = useCallback(async (table: string, column: string, text: string) => {
    const res = await fetch('/api/comments', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: sourceLabel, table, column, comment: text }),
    });
    if (!res.ok) throw new Error('save failed');
    setOverrides((prev) => {
      const next = { ...prev };
      if (text === '') delete next[`${table}\0${column}`];
      else next[`${table}\0${column}`] = text;
      return next;
    });
  }, [sourceLabel]);

  const rels = useMemo(() => (source ? relations(source.schema, inferred) : []), [source, inferred]);
  const issues = useMemo(() => (source ? lint(source.schema) : []), [source]);

  if (!source) {
    return (
      <main className="welcome">
        <h1>MySQL Schema Viewer</h1>
        <SourceLoader
          title="スキーマを読み込む"
          onLoad={(s) => {
            setSource(s);
            setSelected(s.schema.tables[0].name);
          }}
        />
      </main>
    );
  }

  const tables = [...source.schema.tables].sort((a, b) => a.name.localeCompare(b.name));
  const table = tables.find((t) => t.name === selected);
  const q = query.toLowerCase();
  const matched = tables.filter(
    (t) => t.name.toLowerCase().includes(q) || t.columns.some((c) => c.name.toLowerCase().includes(q)),
  );
  const download = async (kind: 'html' | 'wiki') => {
    const input = { title: source.label, tables, relations: rels, comment, issues, warnings: source.schema.warnings, selected };
    const body = kind === 'html' ? await toHtml(input) : toWiki(input);
    const type = kind === 'html' ? 'text/html' : 'text/plain';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: `${type};charset=utf-8` }));
    a.download = `${source.label.replace(/[^\w.-]+/g, '_')}.${kind === 'html' ? 'html' : 'confluence.txt'}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const open = (name: string) => {
    if (!tables.some((t) => t.name === name)) return;
    setSelected(name);
    setView('tables');
  };

  return (
    <div className="app">
      <header>
        <strong>MySQL Schema Viewer</strong>
        <span className="muted">{source.label} ({tables.length}テーブル)</span>
        <nav className="tabs">
          {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => (
            <button key={v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>
              {VIEWS[v]}{v === 'lint' && ` (${issues.length})`}
            </button>
          ))}
        </nav>
        <label><input type="checkbox" checked={inferred} onChange={(e) => setInferred(e.target.checked)} /> 推測リレーションを表示</label>
        <button onClick={() => download('html')}>HTMLでダウンロード</button>
        <button onClick={() => download('wiki')}>Confluence形式でダウンロード</button>
        <button onClick={() => { setSource(null); setOther(null); setQuery(''); }}>別のスキーマを開く</button>
      </header>
      <aside>
        <input type="search" placeholder="テーブル・カラムを検索" value={query} onChange={(e) => setQuery(e.target.value)} />
        <ul>
          {matched.map((t) => (
            <li key={t.name}>
              <button
                className={t.name === selected ? 'active' : ''}
                title={comment(t.name, '', t.comment)}
                onClick={() => (view === 'er' ? setSelected(t.name) : open(t.name))}
              >
                {t.name}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <main>
        {source.schema.warnings.length > 0 && (
          <details className="warnings">
            <summary>解析できなかった箇所があります ({source.schema.warnings.length})</summary>
            <ul>{source.schema.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </details>
        )}
        {view === 'tables' && table && <TableDetail table={table} relations={rels} onSelect={open} comment={comment} onComment={saveComment} />}
        {view === 'er' && <ErDiagram tables={tables} relations={rels} selected={selected} onSelect={setSelected} />}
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
        {view === 'diff' && <DiffView base={source} other={other} setOther={setOther} />}
      </main>
    </div>
  );
}
