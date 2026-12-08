import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SchemaView } from '../components/SchemaView';
import type { Source } from '../components/SourceLoader';
import { parseCsv } from '../lib/csv';
import { SCHEMA_FILES, schemaFromCsv, type SchemaCsv } from '../lib/schema-csv';
import '../style.css';

interface Data {
  source: Source;
  selected: string;
  overrides: Map<string, string>;
}

async function loadText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.text()).replace(/^\uFEFF/, '');
}

async function load(): Promise<Data> {
  const [texts, commentText] = await Promise.all([
    Promise.all(SCHEMA_FILES.map((file) => loadText(`data/${file}`))),
    loadText('data/comments.csv'),
  ]);
  const { meta, schema } = schemaFromCsv(Object.fromEntries(SCHEMA_FILES.map((file, i) => [file, texts[i]])) as SchemaCsv);
  const overrides = new Map<string, string>();
  for (const [table, column = '', comment = ''] of parseCsv(commentText).slice(1)) overrides.set(`${table}\0${column}`, comment);
  document.title = meta.title;
  return { source: { label: meta.title, schema }, selected: meta.selected, overrides };
}

function Viewer() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    load().then(setData, (e) => setError(
      location.protocol === 'file:'
        ? 'file:// では開けません。Webサーバー (GitHub / GitLab Pages や `npx serve` など) 経由で開いてください。'
        : `読み込みに失敗しました: ${e.message}`,
    ));
  }, []);
  if (error) return <main className="welcome"><p className="error">{error}</p></main>;
  if (!data) return <main className="welcome"><p className="muted">読み込み中...</p></main>;
  return (
    <SchemaView
      source={data.source}
      initialSelected={data.selected}
      comment={(table, column, original) => data.overrides.get(`${table}\0${column}`) ?? original}
    />
  );
}

createRoot(document.getElementById('root')!).render(<Viewer />);
