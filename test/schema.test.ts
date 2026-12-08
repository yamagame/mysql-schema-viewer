import { linkify } from '../src/lib/linkify';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffSchemas } from '../src/lib/diff';
import { lint } from '../src/lib/lint';
import { parseSchema } from '../src/lib/parse';
import { relations } from '../src/lib/relations';
import { parseCsv, toCsv } from '../src/lib/csv';
import { buildPackage } from '../src/lib/package';
import { schemaFromCsv, schemaToCsv, SCHEMA_FILES } from '../src/lib/schema-csv';
import { planImport } from '../src/lib/import-comments';
import { openCommentStore } from '../server/comments';
import { crc32 } from '../src/lib/zip';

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

describe('エクスポートパッケージ', () => {
  const decode = (data: Uint8Array | undefined) => new TextDecoder().decode(data);

  /** ZIPのセントラルディレクトリを読んで全ファイルを取り出す */
  async function unzip(blob: Blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const v = new DataView(bytes.buffer);
    const eocd = bytes.length - 22;
    expect(v.getUint32(eocd, true)).toBe(0x06054b50);
    const files = new Map<string, Uint8Array>();
    let p = v.getUint32(eocd + 16, true);
    for (let n = v.getUint16(eocd + 10, true); n > 0; n--) {
      const method = v.getUint16(p + 10, true);
      const crc = v.getUint32(p + 16, true);
      const size = v.getUint32(p + 20, true);
      const nameLen = v.getUint16(p + 28, true);
      const local = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      let data = bytes.subarray(start, start + size);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      expect(crc32(data), name).toBe(crc);
      files.set(name, data);
      p += 46 + nameLen;
    }
    return files;
  }

  it('CSVの引用符・改行を往復できる', () => {
    const rows = [['table', 'column', 'comment'], ['users', 'email', 'メール, "引用"\n改行']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it('スキーマ定義をCSVに書き出して同じ内容に戻せる', () => {
    for (const name of ['before', 'after']) {
      const schema = load(name);
      const csv = schemaToCsv(schema, { title: 'タイトル, "引用"', selected: 'orders' });
      expect(Object.keys(csv)).toEqual([...SCHEMA_FILES]);
      const back = schemaFromCsv(csv);
      expect(back.meta).toEqual({ title: 'タイトル, "引用"', selected: 'orders' });
      expect(back.schema).toEqual(schema);
    }
    const tricky = parseSchema(
      "CREATE TABLE a (id int, x int, y int, `e` int AS (id + x) STORED, PRIMARY KEY (id), KEY k1 (x, (id + 1)), KEY (y), FOREIGN KEY (x, y) REFERENCES b (p, q) ON DELETE CASCADE, FOREIGN KEY (id) REFERENCES b (p)) COMMENT='改行\nあり, \"引用\"';" +
      'CREATE TABLE b (p int, q int, PRIMARY KEY (p, q));',
    );
    expect(schemaFromCsv(schemaToCsv(tricky, { title: '', selected: '' })).schema).toEqual(tricky);
  });

  it('スキーマ定義とコメントをプレーンテキストのCSVで持つZIPを作る', async () => {
    const viewerJs = new TextEncoder().encode('console.log("viewer");'.repeat(50));
    const blob = await buildPackage({
      title: 'サンプル <db>', schema: before, selected: 'orders', viewerJs, viewerCss: new TextEncoder().encode('body{}'),
      overrides: { 'users\0email': 'メール, "引用"\n改行', 'users\0': 'ユーザー(編集)' },
    });
    const files = await unzip(blob);
    expect([...files.keys()]).toEqual([
      'index.html', 'viewer.js', 'viewer.css', ...SCHEMA_FILES.map((f) => `data/${f}`), 'data/comments.csv', '.nojekyll',
    ]);
    expect(decode(files.get('index.html'))).toContain('<title>サンプル &lt;db&gt;</title>');
    expect(decode(files.get('viewer.js'))).toBe('console.log("viewer");'.repeat(50));
    // gzip ではなく、そのまま読めるテキストであること
    expect(decode(files.get('data/tables.csv'))).toContain('users,InnoDB');
    const back = schemaFromCsv(Object.fromEntries(SCHEMA_FILES.map((f) => [f, decode(files.get(`data/${f}`))])) as never);
    expect(back.meta).toEqual({ title: 'サンプル <db>', selected: 'orders' });
    expect(back.schema).toEqual(before);
    expect(parseCsv(decode(files.get('data/comments.csv')))).toEqual([
      ['table', 'column', 'comment'], ['users', 'email', 'メール, "引用"\n改行'], ['users', '', 'ユーザー(編集)'],
    ]);
  });
});

describe('コメントCSVの取り込み', () => {
  const csv = (...lines: string[]) => ['table,column,comment', ...lines].join('\n');

  it('現在のスキーマと保存済みコメントに照らして取り込む内容を整理する', () => {
    const plan = planImport(
      csv(
        'users,,ユーザー', // 元のコメントと同じ -> 変更なし
        'users,email,"メール, ""引用""\n改行"', // 新規
        'users,name,上書き', // 保存済みを上書き
        'users,name,後の行が勝つ',
        'users,nope,存在しないカラム',
        'ghost,,存在しないテーブル',
        'orders,status,',  // 空 -> 対象外
        '',
      ),
      before,
      { 'users\0name': '保存済み' },
    );
    expect(plan.rows).toEqual([
      { table: 'users', column: 'email', comment: 'メール, "引用"\n改行' },
      { table: 'users', column: 'name', comment: '後の行が勝つ' },
    ]);
    expect(plan).toMatchObject({ overwrite: 1, unchanged: 1, ignored: 1 });
    expect(plan.unknown.map((r) => `${r.table}.${r.column}`)).toEqual(['users.nope', 'ghost.']);
  });

  it('BOM付き・CRLFのCSVを読め、形式が違えば拒否する', () => {
    expect(planImport('\uFEFFtable,column,comment\r\nusers,email,x\r\n', before, {}).rows).toHaveLength(1);
    expect(() => planImport('a,b,c\n1,2,3', before, {})).toThrow('table,column,comment');
    expect(() => planImport('', before, {})).toThrow();
  });

  it('SQLiteへまとめて保存し、失敗時は1件も反映しない', () => {
    const store = openCommentStore(':memory:');
    store.set('s', 'users', 'name', '旧');
    store.setMany('s', [
      { table: 'users', column: 'name', comment: '新' },
      { table: 'users', column: '', comment: 'テーブル' },
    ]);
    expect(store.list('s').map((r) => `${r.table}.${r.column}=${r.comment}`).sort()).toEqual(['users.=テーブル', 'users.name=新']);
    expect(() => store.setMany('s', [{ table: 'a', column: '', comment: 'x' }, { table: null as never, column: '', comment: 'y' }])).toThrow();
    expect(store.list('s')).toHaveLength(2);
  });
});

describe('linkify', () => {
  it('http(s)のURLだけをリンクにし、句読点や後続の日本語は含めない', () => {
    const urls = (text: string) => linkify(text).filter((s) => s.url).map((s) => s.text);
    const text = '仕様はhttps://example.com/a?b=1&c=2#dを参照。\n(http://example.com/Foo_(bar)). javascript:alert(1)';
    expect(urls(text)).toEqual(['https://example.com/a?b=1&c=2#d', 'http://example.com/Foo_(bar)']);
    expect(linkify(text).map((s) => s.text).join('')).toBe(text);
  });
});
