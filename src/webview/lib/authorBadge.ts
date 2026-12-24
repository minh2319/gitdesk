/** One or two letters that stand for an author: "Trần Văn An" is TA, "dependabot[bot]" is D */
export function authorInitials(name: string): string {
  const words = name
    .replace(/\[.*?\]|\(.*?\)/g, ' ')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
  const ends = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return ends.map((word) => word.normalize('NFC').match(/./u)![0].toUpperCase()).join('') || '?';
}

/** By name, which is what the list shows: many people commit from more than one address */
export function authorHue(name: string): number {
  let hash = 0;
  for (const char of name.trim().normalize('NFC').toLowerCase()) {
    hash = (hash * 31 + char.codePointAt(0)!) % 360_007;
  }
  // Steps of 24 degrees: closer hues look alike
  return (hash % 15) * 24;
}
