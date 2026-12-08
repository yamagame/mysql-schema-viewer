export interface Segment {
  text: string;
  url?: boolean;
}

// 直後に日本語が続いてもリンクに含めないよう、URLはASCII文字に限る
const URL_PATTERN = /(https?:\/\/[!#-;=?-~]+)/;

/** 文末の句読点や、対応する開き括弧のない閉じ括弧はURLに含めない */
function trimUrl(url: string): string {
  const count = (c: string) => url.split(c).length - 1;
  for (;;) {
    const last = url.at(-1)!;
    const unmatched = (last === ')' && count(')') > count('(')) || (last === ']' && count(']') > count('['));
    if (!unmatched && !".,:;!?'".includes(last)) return url;
    url = url.slice(0, -1);
  }
}

export function linkify(text: string): Segment[] {
  const segments: Segment[] = [];
  let plain = '';
  text.split(URL_PATTERN).forEach((part, i) => {
    if (i % 2 === 0) {
      plain += part;
      return;
    }
    const url = trimUrl(part);
    if (plain) segments.push({ text: plain });
    segments.push({ text: url, url: true });
    plain = part.slice(url.length);
  });
  if (plain) segments.push({ text: plain });
  return segments;
}
