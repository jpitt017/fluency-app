/** Source-only support validation, shared by the readiness gate and tests.
 * Human semantic review still decides whether words paraphrase a tested item.
 */
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const normalize = (value) => String(value ?? '').toLocaleLowerCase('en-GB').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
export function inputSupportIssues(support, source, skill) {
  const issues = [];
  if (!text(support?.before) || !text(support?.after)) issues.push('needs Before and an optional personal After question');
  if (!text(support?.[skill === 'reading' ? 'noticeForTask' : 'noticing'])) issues.push('needs a task-language noticing prompt');
  const words = support?.wordsToKnow ?? [];
  if (words.length < 4 || words.length > 6) issues.push('Words to know needs 4–6 entries');
  const stems = normalize((support?.glossCheck ?? []).map((item) => item.stem).join(' '));
  const seen = new Set();
  for (const word of words) {
    const term = normalize(word.term).replace(/^(a|an|the) /, '');
    if (!text(word.word) || !term || !text(word.meaning) || !text(word.es)) issues.push('each word needs a label, source term, B1 meaning and Spanish');
    if (seen.has(term)) issues.push(`duplicate Word to know: ${word.word}`);
    seen.add(term);
    if (term && !normalize(source).includes(term)) issues.push(`Word to know not in source: ${word.word}`);
    if (term && stems.includes(term)) issues.push(`Word to know overlaps a gloss check: ${word.word}`);
  }
  return issues;
}
