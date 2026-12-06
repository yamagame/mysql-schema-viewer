import { useState, type FormEvent } from 'react';
import { parseSchema } from '../lib/parse';
import type { Schema } from '../lib/types';

export interface Source {
  label: string;
  schema: Schema;
}

export function SourceLoader({ title, onLoad }: { title: string; onLoad: (source: Source) => void }) {
  const [mode, setMode] = useState<'ddl' | 'db'>('ddl');
  const [ddl, setDdl] = useState('');
  const [conn, setConn] = useState({ host: '127.0.0.1', port: '3306', user: 'root', password: '', database: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = (label: string, sql: string) => {
    const schema = parseSchema(sql);
    if (!schema.tables.length) return setError('CREATE TABLE 文が見つかりませんでした');
    setError('');
    onLoad({ label, schema });
  };

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/schema', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(conn),
      });
      const body = await res.json().catch(() => ({ error: 'APIサーバーに接続できません' }));
      if (!res.ok) setError(body.error);
      else load(`${conn.database} @ ${conn.host}:${conn.port}`, body.ddl);
    } catch {
      setError('APIサーバーに接続できません');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="loader">
      <h2>{title}</h2>
      <div className="tabs">
        <button className={mode === 'ddl' ? 'active' : ''} onClick={() => setMode('ddl')}>DDL</button>
        <button className={mode === 'db' ? 'active' : ''} onClick={() => setMode('db')}>DB接続</button>
      </div>
      {mode === 'ddl' ? (
        <div className="form">
          <label>
            SQLファイル
            <input
              type="file"
              accept=".sql,.txt"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) load(file.name, await file.text());
                e.target.value = '';
              }}
            />
          </label>
          <label>
            または貼り付け
            <textarea
              rows={10}
              value={ddl}
              placeholder="mysqldump --no-data の出力や CREATE TABLE 文"
              onChange={(e) => setDdl(e.target.value)}
            />
          </label>
          <button className="primary" disabled={!ddl.trim()} onClick={() => load('貼り付けたDDL', ddl)}>解析する</button>
        </div>
      ) : (
        <form className="form" onSubmit={connect}>
          {(['host', 'port', 'user', 'password', 'database'] as const).map((key) => (
            <label key={key}>
              {key}
              <input
                type={key === 'password' ? 'password' : 'text'}
                value={conn[key]}
                required={key !== 'password'}
                onChange={(e) => setConn({ ...conn, [key]: e.target.value })}
              />
            </label>
          ))}
          <button className="primary" disabled={busy}>{busy ? '取得中…' : '接続して読み込む'}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
