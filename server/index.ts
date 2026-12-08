import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import mysql from 'mysql2/promise';
import { openCommentStore } from './comments';

const app = new Hono();
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

// ローカル専用: DNSリバインディングと他サイトからのリクエストを拒否する
app.use('/api/*', async (c, next) => {
  const host = (c.req.header('host') ?? '').split(':')[0];
  const origin = c.req.header('origin');
  if (!LOCAL_HOSTS.has(host) || (origin && !LOCAL_HOSTS.has(new URL(origin).hostname))) {
    return c.json({ error: 'forbidden' }, 403);
  }
  if (c.req.method === 'POST' && !c.req.header('content-type')?.startsWith('application/json')) {
    return c.json({ error: 'JSON only' }, 415);
  }
  await next();
});

const quote = (name: string) => '`' + name.replaceAll('`', '``') + '`';

app.post('/api/schema', async (c) => {
  const { host, port, user, password, database } = await c.req.json();
  if (!host || !user || !database) return c.json({ error: 'host / user / database は必須です' }, 400);
  let conn: mysql.Connection | undefined;
  try {
    conn = await mysql.createConnection({
      host, port: Number(port) || 3306, user, password, database, connectTimeout: 10_000,
    });
    const [tables] = await conn.query<mysql.RowDataPacket[]>(
      "SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'",
    );
    const ddl: string[] = [];
    for (const row of tables) {
      const name = String(Object.values(row)[0]);
      const [rows] = await conn.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE ${quote(name)}`);
      ddl.push(`${rows[0]['Create Table']};`);
    }
    return c.json({ ddl: ddl.join('\n\n') });
  } catch (e) {
    const err = e as { message?: string; code?: string };
    return c.json({ error: err.message || err.code || '接続に失敗しました' }, 502);
  } finally {
    await conn?.end().catch(() => {});
  }
});

// 編集したコメントはローカルのSQLiteにだけ保存する (接続先のMySQLには反映しない)
const comments = openCommentStore();

app.get('/api/comments', (c) => c.json(comments.list(c.req.query('source') ?? '')));

app.put('/api/comments', async (c) => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b.source !== 'string' || typeof b.table !== 'string' || !b.table
    || typeof b.comment !== 'string' || (b.column != null && typeof b.column !== 'string')) {
    return c.json({ error: 'invalid request' }, 400);
  }
  comments.set(b.source, b.table, b.column ?? '', b.comment.trim());
  return c.json({ ok: true });
});

app.use('/*', serveStatic({ root: './dist' }));

const port = Number(process.env.PORT) || 8787;
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`API: http://127.0.0.1:${port}`);
});
