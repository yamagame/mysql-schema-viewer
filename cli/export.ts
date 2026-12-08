// DDLから、アプリの「静的サイトをZIPでダウンロード」と同じZIPを作るCLI
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { parseCsv } from '../src/lib/csv';
import { buildPackage } from '../src/lib/package';
import { parseSchema } from '../src/lib/parse';

const USAGE = `使い方: npm run export -- <schema.sql | -> [オプション]

  -  を指定すると標準入力から読み込みます

  -o, --output <file>    出力するZIP (既定: <タイトル>.zip)
      --title <text>     ページのタイトル (既定: 入力ファイル名)
      --table <name>     最初に表示するテーブル
      --comments <file>  コメントを差し替えるCSV (table,column,comment)
  -h, --help             このヘルプを表示する`;

// npm run はプロジェクト直下に移動するため、相対パスは実行した場所を基準にする
const fromCwd = (path: string) => resolve(process.env.INIT_CWD ?? process.cwd(), path);

function viewer(name: string): Uint8Array {
  try {
    return readFileSync(new URL(`../public/viewer/${name}`, import.meta.url));
  } catch {
    throw new Error('ビューアーがありません。npm run build:viewer を実行してください');
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      title: { type: 'string' },
      table: { type: 'string' },
      comments: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(USAGE);
  if (positionals.length !== 1) throw new Error(USAGE);

  const [input] = positionals;
  const schema = parseSchema(input === '-' ? await text(process.stdin) : readFileSync(fromCwd(input), 'utf8'));
  if (!schema.tables.length) throw new Error('CREATE TABLE 文が見つかりませんでした');
  for (const warning of schema.warnings) console.warn(`警告: ${warning}`);

  const selected = values.table ?? '';
  if (selected && !schema.tables.some((t) => t.name === selected)) throw new Error(`テーブルがありません: ${selected}`);

  const overrides: Record<string, string> = {};
  if (values.comments) {
    const csv = readFileSync(fromCwd(values.comments), 'utf8').replace(/^﻿/, '');
    for (const [table, column = '', comment = ''] of parseCsv(csv).slice(1)) {
      if (table && comment) overrides[`${table}\0${column}`] = comment;
    }
  }

  const title = values.title ?? (input === '-' ? 'schema' : basename(input));
  const blob = await buildPackage({
    title, schema, overrides, selected, viewerJs: viewer('viewer.js'), viewerCss: viewer('viewer.css'),
  });
  const output = fromCwd(values.output ?? `${title.replace(/[^\w.-]+/g, '_')}.zip`);
  writeFileSync(output, new Uint8Array(await blob.arrayBuffer()));
  console.log(`${output} (${schema.tables.length} テーブル)`);
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
