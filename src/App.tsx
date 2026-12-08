import { useCallback, useEffect, useState } from 'react';
import { SchemaView } from './components/SchemaView';
import { SourceLoader, type Source } from './components/SourceLoader';
import { buildPackage } from './lib/package';

async function fetchViewer(file: string) {
  const res = await fetch(`/viewer/${file}`);
  // 未ビルドのとき、開発サーバーは index.html を 200 で返す
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(file);
  return new Uint8Array(await res.arrayBuffer());
}

export function App() {
  const [source, setSource] = useState<Source | null>(null);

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
          <button onClick={() => download(selected)}>静的サイトをZIPでダウンロード</button>
          <button onClick={() => setSource(null)}>別のスキーマを開く</button>
        </>
      )}
    />
  );
}
