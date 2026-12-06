import { useMemo, useState } from 'react';
import { diffSchemas } from '../lib/diff';
import { SourceLoader, type Source } from './SourceLoader';

const LABEL = { added: '追加', removed: '削除', changed: '変更' };

export function DiffView({ base, other, setOther }: {
  base: Source;
  other: Source | null;
  setOther: (s: Source | null) => void;
}) {
  const [reversed, setReversed] = useState(false);
  const result = useMemo(() => {
    if (!other) return [];
    return reversed ? diffSchemas(other.schema, base.schema) : diffSchemas(base.schema, other.schema);
  }, [base, other, reversed]);

  if (!other) return <SourceLoader title="比較先のスキーマを読み込む" onLoad={setOther} />;
  const [from, to] = reversed ? [other, base] : [base, other];
  return (
    <div className="detail">
      <h2>差分: {from.label} → {to.label}</h2>
      <p className="actions">
        <button onClick={() => setReversed(!reversed)}>向きを入れ替える</button>
        <button onClick={() => setOther(null)}>比較先を変更</button>
      </p>
      {other.schema.warnings.map((w, i) => <p className="error" key={i}>比較先: {w}</p>)}
      {result.length === 0 && <p>差分はありません。</p>}
      {result.map((t) => (
        <section key={t.table}>
          <h3><span className={`badge ${t.kind}`}>{LABEL[t.kind]}</span> {t.table}</h3>
          {t.changes.length > 0 && (
            <table>
              <thead><tr><th>種別</th><th>対象</th><th>変更前</th><th>変更後</th></tr></thead>
              <tbody>
                {t.changes.map((c) => (
                  <tr key={c.target}>
                    <td><span className={`badge ${c.kind}`}>{LABEL[c.kind]}</span></td>
                    <td>{c.target}</td>
                    <td><code>{c.before}</code></td>
                    <td><code>{c.after}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}
    </div>
  );
}
