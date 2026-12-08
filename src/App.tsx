import { useCallback, useEffect, useRef, useState } from 'react';
import { SchemaView } from './components/SchemaView';
import { SourceLoader, type Source } from './components/SourceLoader';
import { planImport, type ImportPlan } from './lib/import-comments';
import { buildPackage } from './lib/package';

async function fetchViewer(file: string) {
  const res = await fetch(`/viewer/${file}`);
  // 未ビルドのとき、開発サーバーは index.html を 200 で返す
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(file);
  return new Uint8Array(await res.arrayBuffer());
}

function summarize(plan: ImportPlan): string {
  const lines = [`取り込み: ${plan.rows.length}件 (うち保存済みのコメントを上書き: ${plan.overwrite}件)`];
  if (plan.unchanged) lines.push(`変更なし: ${plan.unchanged}件`);
  if (plan.ignored) lines.push(`空のコメント (対象外): ${plan.ignored}件`);
  if (plan.unknown.length) {
    const names = plan.unknown.slice(0, 5).map((r) => (r.column ? `${r.table}.${r.column}` : r.table));
    lines.push(`スキーマにないテーブル・カラム (対象外): ${plan.unknown.length}件 (${names.join(', ')}${plan.unknown.length > 5 ? ' ...' : ''})`);
  }
  return lines.join('\n');
}

export function App() {
  const [source, setSource] = useState<Source | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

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

  // comments.csv を、開いているスキーマのコメントとしてローカルのSQLiteに取り込む
  const importComments = async (file: File) => {
    if (!source) return;
    try {
      const plan = planImport(await file.text(), source.schema, overrides);
      if (plan.rows.length === 0) return alert(`取り込む内容がありません。\n\n${summarize(plan)}`);
      if (!confirm(`${file.name} を「${source.label}」のコメントとして取り込みます。\n\n${summarize(plan)}`)) return;
      const res = await fetch('/api/comments/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: source.label, comments: plan.rows }),
      });
      if (!res.ok) throw new Error('保存に失敗しました');
      setOverrides((prev) => ({ ...prev, ...Object.fromEntries(plan.rows.map((r) => [`${r.table}\0${r.column}`, r.comment])) }));
      alert(`${plan.rows.length}件のコメントを取り込みました`);
    } catch (e) {
      alert((e as Error).message);
    }
  };

  if (!source) {
    return (
      <main className="welcome">
        <h1>MySQL Schema Viewer</h1>
        <SourceLoader title="スキーマを読み込む" onLoad={setSource} />
      </main>
    );
  }

  // GitHub / GitLab Pages に置ける静的ファイル一式をZIPでダウンロードする
  const download = async (selected: string) => {
    try {
      const [viewerJs, viewerCss] = await Promise.all([fetchViewer('viewer.js'), fetchViewer('viewer.css')]);
      const blob = await buildPackage({ title: source.label, schema: source.schema, overrides, selected, viewerJs, viewerCss });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${source.label.replace(/[^\w.-]+/g, '_')}.zip`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      alert('ビューアーのファイルを取得できません。npm run build:viewer を実行してください。');
    }
  };

  return (
    <SchemaView
      key={source.label}
      source={source}
      comment={comment}
      onComment={saveComment}
      diff
      headerActions={({ selected }) => (
        <>
          <button onClick={() => importInput.current?.click()}>コメントCSVを取り込む</button>
          <input
            ref={importInput}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) importComments(file);
            }}
          />
          <button onClick={() => download(selected)}>静的サイトをZIPでダウンロード</button>
          <button onClick={() => setSource(null)}>別のスキーマを開く</button>
        </>
      )}
    />
  );
}
