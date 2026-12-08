import type { Relation, Table } from '../lib/types';
import { EditableComment } from './EditableComment';

export function TableDetail({ table, relations, onSelect, comment, onComment }: {
  table: Table;
  relations: Relation[];
  onSelect: (name: string) => void;
  /** ローカルに保存した上書きコメントを優先して返す */
  comment: (table: string, column: string, original?: string) => string | undefined;
  /** 指定しないとコメントは読み取り専用 */
  onComment?: (table: string, column: string, comment: string) => Promise<void>;
}) {
  const related = relations.filter((r) => r.table === table.name || r.refTable === table.name);
  const link = (name: string) => <button className="link" onClick={() => onSelect(name)}>{name}</button>;
  return (
    <div className="detail">
      <h2>{table.name}</h2>
      <p className="muted">
        {[table.engine, table.charset, table.collation].filter(Boolean).join(' / ')}
      </p>
      <p>
        コメント:{' '}
        <EditableComment
          value={comment(table.name, '', table.comment)}
          original={table.comment}
          onSave={onComment && ((v) => onComment(table.name, '', v))}
        />
      </p>

      <h3>カラム</h3>
      <table>
        <thead><tr><th>名前</th><th>型</th><th>NULL</th><th>デフォルト</th><th>その他</th><th>コメント</th></tr></thead>
        <tbody>
          {table.columns.map((c) => (
            <tr key={c.name}>
              <td><code>{c.name}</code></td>
              <td><code>{c.type}</code></td>
              <td>{c.nullable ? '○' : ''}</td>
              <td><code>{c.default}</code></td>
              <td>
                {[c.autoIncrement && 'AUTO_INCREMENT', c.onUpdate && `ON UPDATE ${c.onUpdate}`, c.generated && `AS (${c.generated})`, c.collation]
                  .filter(Boolean).join(' ')}
              </td>
              <td>
                <EditableComment
                  value={comment(table.name, c.name, c.comment)}
                  original={c.comment}
                  onSave={onComment && ((v) => onComment(table.name, c.name, v))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>インデックス</h3>
      <table>
        <thead><tr><th>名前</th><th>種類</th><th>カラム</th></tr></thead>
        <tbody>
          {table.indexes.map((i) => (
            <tr key={i.name}><td><code>{i.name}</code></td><td>{i.kind}</td><td><code>{i.columns.join(', ')}</code></td></tr>
          ))}
        </tbody>
      </table>

      <h3>リレーション</h3>
      {related.length === 0 ? <p className="muted">なし</p> : (
        <table>
          <thead><tr><th>参照元</th><th>参照先</th><th>根拠</th></tr></thead>
          <tbody>
            {related.map((r, i) => (
              <tr key={i}>
                <td>{link(r.table)}.<code>{r.columns.join(', ')}</code></td>
                <td>{link(r.refTable)}.<code>{r.refColumns.join(', ')}</code></td>
                <td>{r.inferred ? '推測' : '外部キー'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
