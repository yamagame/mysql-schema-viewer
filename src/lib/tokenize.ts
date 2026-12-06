export interface Token {
  /** word: 引用なし, ident: `name`, string: '...' */
  type: 'word' | 'ident' | 'string' | 'punct';
  value: string;
  start: number;
  end: number;
}

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0' };

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  const n = sql.length;
  let i = 0;
  let inConditional = false;

  while (i < n) {
    const ch = sql[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === '#' || (ch === '-' && sql[i + 1] === '-' && /\s|^$/.test(sql[i + 2] ?? ''))) {
      while (i < n && sql[i] !== '\n') i++;
    } else if (ch === '/' && sql[i + 1] === '*') {
      if (sql[i + 2] === '!') {
        // /*!50100 ... */ はMySQLが実行する内容なので中身を読む
        i += 3;
        while (/\d/.test(sql[i] ?? '')) i++;
        inConditional = true;
      } else {
        const end = sql.indexOf('*/', i + 2);
        i = end < 0 ? n : end + 2;
      }
    } else if (inConditional && ch === '*' && sql[i + 1] === '/') {
      inConditional = false;
      i += 2;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      const start = i++;
      let value = '';
      while (i < n) {
        if (sql[i] === '\\' && ch !== '`') {
          value += ESCAPES[sql[i + 1]] ?? sql[i + 1] ?? '';
          i += 2;
        } else if (sql[i] === ch) {
          if (sql[i + 1] !== ch) break;
          value += ch;
          i += 2;
        } else {
          value += sql[i++];
        }
      }
      i++;
      tokens.push({ type: ch === '`' ? 'ident' : 'string', value, start, end: i });
    } else if (/[\p{L}\p{N}_$]/u.test(ch)) {
      const start = i;
      while (i < n && /[\p{L}\p{N}_$]/u.test(sql[i])) i++;
      tokens.push({ type: 'word', value: sql.slice(start, i), start, end: i });
    } else {
      tokens.push({ type: 'punct', value: ch, start: i, end: i + 1 });
      i++;
    }
  }
  return tokens;
}
