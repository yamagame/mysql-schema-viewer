import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffSchemas } from '../src/lib/diff';
import { lint } from '../src/lib/lint';
import { parseSchema } from '../src/lib/parse';
import { relations } from '../src/lib/relations';

const load = (name: string) => parseSchema(readFileSync(`sample/${name}.sql`, 'utf8'));
const before = load('before');

describe('parseSchema', () => {
  it('カラム・インデックス・外部キーを読み取る', () => {
    expect(before.warnings).toEqual([]);
    expect(before.tables).toHaveLength(6);
    const users = before.tables[0];
    expect(users.columns[1]).toMatchObject({ name: 'email', type: 'varchar(255)', nullable: false, comment: 'ログインID' });
    expect(users.columns[3].default).toBe('CURRENT_TIMESTAMP');
    expect(users.comment).toBe('ユーザー');
    expect(before.tables[4].foreignKeys[0]).toMatchObject({ refTable: 'orders', onDelete: 'CASCADE' });
  });

  it('ダンプ特有の構文と厄介な文字列を扱える', () => {
    const { tables, warnings } = parseSchema(`
      -- comment; CREATE TABLE no (id int);
      /*!40101 SET NAMES utf8mb4 */;
      DROP TABLE IF EXISTS t;
      CREATE TABLE IF NOT EXISTS db.t (
        id int(11) unsigned NOT NULL PRIMARY KEY,
        \`key\` varchar(10) DEFAULT 'a;,)' COMMENT 'it''s',
        n int DEFAULT -1,
        b bit(1) DEFAULT b'0',
        g int GENERATED ALWAYS AS ((n + 1)) STORED,
        INDEX ((lower(\`key\`))),
        KEY p (\`key\`(5) DESC)
      ) /*!50100 PARTITION BY HASH (id) */;
      INSERT INTO t VALUES (1, ');', 1, 0);
      DELIMITER ;;
      CREATE TRIGGER x BEFORE INSERT ON t FOR EACH ROW BEGIN SET @a = 1; END ;;
      DELIMITER ;
      ALTER TABLE t ADD COLUMN extra text, ADD UNIQUE KEY u (n);
      CREATE INDEX i ON t (n, id);
      CREATE TABLE t2 LIKE t;
    `);
    expect(warnings).toEqual([]);
    const [t, t2] = tables;
    expect(t.columns.map((c) => c.name)).toEqual(['id', 'key', 'n', 'b', 'g', 'extra']);
    expect(t.columns[0].type).toBe('int(11) unsigned');
    expect(t.columns[1]).toMatchObject({ default: "'a;,)'", comment: "it's" });
    expect(t.columns[2].default).toBe('-1');
    expect(t.columns[3].default).toBe("b'0'");
    expect(t.columns[4].generated).toBe('(n + 1)');
    expect(t.indexes.map((i) => i.columns)).toEqual([['id'], ['(lower(`key`))'], ['key(5)'], ['n'], ['n', 'id']]);
    expect(t2.columns).toHaveLength(6);
  });
});

describe('analysis', () => {
  it('命名からリレーションを推測する', () => {
    const inferred = relations(before).filter((r) => r.inferred).map((r) => `${r.table}.${r.columns}>${r.refTable}`);
    expect(inferred.sort()).toEqual([
      'access_logs.user_id>users', 'categories.parent_id>categories',
      'order_items.product_id>products', 'orders.user_id>users',
    ]);
  });

  it('設計上の問題を検出する', () => {
    const found = lint(before).map((i) => `${i.table}:${i.rule}`);
    expect(found).toEqual(expect.arrayContaining([
      'access_logs:主キーなし', 'access_logs:ストレージエンジン', 'access_logs:文字セット',
      'products:金額に浮動小数点', 'orders:冗長なインデックス', 'orders:型の不一致', 'orders:インデックスなし',
    ]));
  });

  it('差分を比較する', () => {
    const diff = diffSchemas(before, load('after'));
    expect(diff.map((d) => d.table)).toEqual(['orders', 'products']);
    expect(diff[1].changes[0]).toMatchObject({ kind: 'changed', target: 'カラム price' });
    expect(diffSchemas(before, before)).toEqual([]);
  });

  it('SHOW CREATE TABLE の表記ゆれは差分にしない', () => {
    const a = parseSchema('CREATE TABLE t (a int, b int NOT NULL DEFAULT 1) DEFAULT CHARSET=utf8');
    const b = parseSchema(
      "CREATE TABLE t (a int(11) DEFAULT NULL, b int NOT NULL DEFAULT '1') ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci",
    );
    expect(diffSchemas(a, b)).toEqual([]);
  });
});

it('MySQL 5.7 と 8.0 の表記の違いは差分にしない', () => {
  const v57 = parseSchema(
    'CREATE TABLE `t` (`id` int(11) NOT NULL AUTO_INCREMENT, `y` year(4) DEFAULT NULL, PRIMARY KEY (`id`)) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8',
  );
  const v80 = parseSchema(
    'CREATE TABLE `t` (`id` int NOT NULL AUTO_INCREMENT, `y` year DEFAULT NULL, PRIMARY KEY (`id`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3',
  );
  expect(v57.warnings).toEqual([]);
  expect(diffSchemas(v57, v80)).toEqual([]);
});

describe('export', () => {
  const input = {
    title: 't', tables: before.tables, relations: relations(before, true),
    comment: (_t: string, _c: string, o?: string) => o,
    issues: lint(before), warnings: [],
  };
  it('HTMLとConfluence wikiに出力できる', async () => {
    const { toHtml, toWiki } = await import('../src/lib/export');
    const html = await toHtml({
      ...input,
      comment: (t, c, o) => (t === 'users' && c === 'email' ? 'メール, "引用"\n改行' : o),
    });
    expect(html).not.toContain('ログインID');
    const unpack = async (id: string) => {
      const b64 = html.match(new RegExp(`id="${id}"[^>]*>([^<]+)<`))![1];
      const stream = new Blob([Buffer.from(b64, 'base64')]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).text();
    };
    const data = JSON.parse(await unpack('d-schema'));
    expect(data.tables).toHaveLength(6);
    expect(data.tables[0].columns[1].comment).toBe('ログインID');
    expect(await unpack('d-comments')).toBe('table,column,comment\nusers,email,"メール, ""引用""\n改行"');
    expect(html).toContain('<!DOCTYPE html>');
    const wiki = toWiki(input);
    expect(wiki).toContain('h2. users');
    expect(wiki).toContain('||名前||型||NULL||デフォルト||その他||コメント||');
    expect(wiki).toContain('ログインID');
  });
});
