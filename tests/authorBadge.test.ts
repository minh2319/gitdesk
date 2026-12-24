import { describe, expect, it } from 'vitest';
import { authorHue, authorInitials } from '../src/webview/lib/authorBadge';

describe('author badges', () => {
  it.each([
    ['Ada Lovelace', 'AL'],
    ['Trần Văn An', 'TA'],
    ['đỗ hà'.normalize('NFD'), 'ĐH'],
    ['octocat', 'O'],
    ['dependabot[bot]', 'D'],
    ['Sam (Work) Lee', 'SL'],
    ['山田 太郎', '山太'],
    ['🙂', '?'],
    ['', '?'],
  ])('shortens %s to %s', (name, initials) => {
    expect(authorInitials(name)).toBe(initials);
  });

  it('gives an author one hue', () => {
    expect(authorHue('Đỗ Hà')).toBe(authorHue(' đỗ hà '.normalize('NFD')));
    const hues = ['ada', 'bob', 'cam', 'dee', 'eli'].map((n) => authorHue(n));
    expect(new Set(hues).size).toBeGreaterThan(2);
  });
});
