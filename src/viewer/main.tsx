import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SchemaView } from '../components/SchemaView';
import type { Source } from '../components/SourceLoader';
import { parseCsv } from '../lib/csv';
import type { Table } from '../lib/types';
import '../style.css';

interface Data {
  source: Source;
  selected: string;
  overrides: Map<string, string>;
}

/** gzip されていれば展開する (サーバーが Content-Encoding を付けて配信した場合は既に展開済み) */
async function loadText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  return new TextDecoder().decode(bytes);
}

async function load(): Promise<Data> {
  const [schemaText, commentText] = await Promise.all([loadText('data/schema.json.gz'), loadText('data/comments.csv.gz')]);
  const schema = JSON.parse(schemaText) as { title: string; selected: string; tables: Table[]; warnings: string[] };
  const overrides = new Map<string, string>();
  for (const [table, column, comment] of parseCsv(commentText).slice(1)) overrides.set(`${table}\0${column}`, comment);
  document.title = schema.title;
  return { source: { label: schema.title, schema }, selected: schema.selected, overrides };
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
