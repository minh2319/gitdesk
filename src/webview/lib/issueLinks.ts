export type TextPart = string | { issue: number; text: string };

/** Splits a commit message where it names issues or pull requests, such as "#12" */
export function splitIssues(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  // Not in the middle of a word or an address, as in "page.html#12", and not colours such as #123456ff
  for (const m of text.matchAll(/(?<![\p{L}\p{N}_/#&.-])#([1-9]\d{0,8})(?![\p{L}\p{N}_])/gu)) {
    if (m.index > at) {
      parts.push(text.slice(at, m.index));
    }
    parts.push({ issue: Number(m[1]), text: m[0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) {
    parts.push(text.slice(at));
  }
  return parts;
}
