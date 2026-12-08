import { toCsv } from './csv';
import type { Schema } from './types';
import { createZip, type ZipEntry } from './zip';

export interface PackageInput {
  title: string;
  schema: Schema;
  /** 編集したコメント。キーは `テーブル\0カラム` (テーブルコメントのカラムは空) */
  overrides: Record<string, string>;
  /** 最初に表示するテーブル */
  selected: string;
  /** ビューアー本体 (public/viewer の viewer.js / viewer.css) */
  viewerJs: Uint8Array;
  viewerCss: Uint8Array;
}

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * GitHub / GitLab Pages に置ける静的ファイル一式をZIPにする。
 * スキーマは gzip したJSON、編集したコメントは gzip したCSVで持ち、ブラウザ側でビューアーが読み込んで描画する。
 */
export async function buildPackage(input: PackageInput): Promise<Blob> {
  const text = (s: string) => new TextEncoder().encode(s);
  const schemaJson = JSON.stringify({
    title: input.title,
    selected: input.selected,
    tables: input.schema.tables,
    warnings: input.schema.warnings,
  });
  const comments = toCsv([
    ['table', 'column', 'comment'],
    ...Object.entries(input.overrides).map(([key, comment]) => [...key.split('\0'), comment]),
  ]);
  const index = `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(input.title)}</title>
    <link rel="stylesheet" href="viewer.css" />
  </head>
  <body>
    <div id="root">読み込み中...</div>
    <script type="module" src="viewer.js"></script>
  </body>
</html>
`;
  const entries: ZipEntry[] = [
    { name: 'index.html', data: text(index) },
    { name: 'viewer.js', data: input.viewerJs },
    { name: 'viewer.css', data: input.viewerCss },
    { name: 'data/schema.json.gz', data: await gzip(schemaJson), compress: false },
    { name: 'data/comments.csv.gz', data: await gzip(comments), compress: false },
    { name: '.nojekyll', data: new Uint8Array() },
  ];
  return createZip(entries);
}
