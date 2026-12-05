export type SayItEntry = {
  written: string;
  said: string;
  ipa?: string;
  tip: string;
};

const IRREGULAR: Record<string, string> = {
  "can't": 'can not / cannot',
  "won't": 'will not',
  "shan't": 'shall not',
  "let's": 'let us',
};

/** Full form shown when a learner taps a contraction in a practice item. */
export function expandContraction(value: string): string {
  const word = value.replace(/[’‘]/g, "'");
  const lower = word.toLocaleLowerCase('en-GB');
  if (IRREGULAR[lower]) return IRREGULAR[lower];
  const negative = /^(.+?)n't$/i.exec(word);
  if (negative) return `${negative[1]} not`;
  const suffix = /^(.+)'(m|re|ve|ll|d|s)$/i.exec(word);
  if (!suffix) return word;
  const base = suffix[1];
  switch (suffix[2].toLowerCase()) {
    case 'm': return `${base} am`;
    case 're': return `${base} are`;
    case 've': return `${base} have`;
    case 'll': return `${base} will`;
    case 'd': return `${base} had / ${base} would`;
    case 's': return `${base} is / ${base} has`;
    default: return word;
  }
}

/** The authored pronunciation line that contains this contraction, if any. */
export function sayItFor(entries: SayItEntry[] | undefined, contraction: string): SayItEntry | null {
  if (!entries?.length) return null;
  const needle = contraction.toLocaleLowerCase('en-GB');
  return entries.find((entry) => entry.written.toLocaleLowerCase('en-GB').includes(needle)) ?? null;
}

/**
 * Split text into ordinary pieces and contractions while keeping whitespace and
 * punctuation intact for rendering.
 */
export function splitContractions(text: string): { text: string; contraction: boolean }[] {
  const source = String(text ?? '');
  const pattern = /[\p{L}]+(?:['’](?:s|t|re|ve|ll|d|m))?/giu;
  const parts: { text: string; contraction: boolean }[] = [];
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    const word = match[0];
    const index = match.index ?? 0;
    if (!/['’]/.test(word)) continue;
    if (index > last) parts.push({ text: source.slice(last, index), contraction: false });
    parts.push({ text: word, contraction: true });
    last = index + word.length;
  }
  if (!parts.length) return [{ text: source, contraction: false }];
  if (last < source.length) parts.push({ text: source.slice(last), contraction: false });
  return parts;
}
