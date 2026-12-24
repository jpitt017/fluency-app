/** The run summary for the saved-word check: word, card, meaning and Spanish. */
const cell = (value) => String(value ?? '–').replace(/\s+/g, ' ').replaceAll('|', '\\|');

/** What is wrong with one answer, or '' when it passes. */
export function wordProblem({ item, raw, read, error }) {
  if (error) return error;
  if (item.name) return read?.name === true ? '' : 'a name was not refused';
  if (read?.name) return 'taken for a name';
  if (!read) return `refused by the app's checks${raw?.kind ? ` (${raw.kind})` : ''}`;
  if (!item.cards.includes(read.card.toLowerCase())) return `card should be “${item.cards[0]}”`;
  // "round the corner" can fairly be called an adverb or another kind of phrase.
  const loose = (kind) => (kind === 'adverb' ? 'other' : kind);
  return loose(read.kind) === loose(item.kind) ? '' : `should be: ${item.kind}`;
}

export function wordsReport(rows) {
  const problems = rows.map(wordProblem);
  const failed = problems.filter(Boolean).length;
  const lines = rows.map(({ item, raw }, index) => {
    const name = raw?.name === true;
    return `| ${[
      item.tap, name ? '(a name: cannot be saved)' : raw?.card, name ? '–' : raw?.kind, name ? '–' : raw?.meaning, name ? '–' : raw?.spanish,
      problems[index] ? `✗ ${problems[index]}` : '✓', item.sentence,
    ].map(cell).join(' | ')} |`;
  });
  return {
    failed,
    markdown: [
      '## Saved-word meanings on the real model', '',
      `${rows.length - failed} of ${rows.length} passed the automatic checks. Please read the meanings and the Spanish too.`, '',
      '| Word tapped | Card | Kind | Meaning | Spanish | Check | Sentence |', '|---|---|---|---|---|---|---|', ...lines, '',
    ].join('\n'),
  };
}
