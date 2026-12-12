/** Pure projection/helpers for the week 1–4 speaking support pilot. */
export function publicSpeakingSupport(week) {
  const content = week && typeof week === 'object' ? week : null;
  if (!content) return null;
  const { planNotes } = content;
  return { planNotes: [...planNotes] };
}

/** Compare words, not punctuation or the choice of contracted/full forms. */
function phraseWords(value) {
  return String(value ?? '').toLocaleLowerCase('en-GB').replace(/[’]/g, "'")
    .replace(/\bwon't\b/g, 'will not').replace(/\bcan't\b/g, 'cannot')
    .replace(/\b([a-z]+)n't\b/g, '$1 not')
    .replace(/\b([a-z]+)'(m|re|ve|ll|d)\b/g, (_, word, suffix) => `${word} ${{ m: 'am', re: 'are', ve: 'have', ll: 'will', d: 'would' }[suffix]}`)
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/** Recognise listed phrases even when punctuation or contractions differ. */
export function phrasesUsed(text, phrases) {
  const source = ` ${phraseWords(text)} `;
  return (Array.isArray(phrases) ? phrases : []).filter((phrase) => {
    const normalized = phraseWords(phrase);
    if (!normalized) return false;
    if (source.includes(` ${normalized} `)) return true;
    if (normalized === 'i am looking forward to' && /\bi am (?:really |very much )?looking forward to\b/.test(source)) return true;
    // The time in this conditional is an open slot, not a required date.
    if (/^if i do not get a place\b/.test(normalized) && /\bi will$/.test(normalized)) {
      return /\bif i do not get a place(?:\s+[a-z0-9]+){0,8}\s+i will\b/.test(source);
    }
    return false;
  });
}

/** Match only supplied phrase strings, longest-first, without losing other text. */
export function splitHighlightedText(text, phrases) {
  if (!text) return [];
  const ordered = [...phrases].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!ordered.length) return [{ text, highlighted: false }];
  const escaped = ordered.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const expression = new RegExp(`(${escaped.join('|')})`, 'gi');
  return text.split(expression).filter(Boolean).map((part) => ({
    text: part,
    highlighted: ordered.some((phrase) => phrase.toLocaleLowerCase('en-GB') === part.toLocaleLowerCase('en-GB')),
  }));
}

export function validSupportNotes(input, labels) {
  if (!Array.isArray(input) || input.length !== labels.length) return null;
  return labels.map((label, index) => {
    const item = input[index];
    if (!item || item.label !== label || typeof item.note !== 'string') return null;
    return { label, note: item.note.slice(0, 600) };
  }).every(Boolean) ? labels.map((label, index) => ({ label, note: input[index].note.slice(0, 600) })) : null;
}
