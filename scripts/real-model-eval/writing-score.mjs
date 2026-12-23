/** Task 44: pure scoring for the writing evaluation (tested offline). */
import { containsPhrase, matchExpected, outsideExpectedEdits } from './matcher.mjs';

const breaks = (text) => (String(text ?? '').match(/\n+/g) ?? []).map((value) => value.length).join(',');
const sentencesOf = (text) => String(text).match(/[^.!?\n]+[.!?]*/g)?.map((value) => value.trim()).filter(Boolean) ?? [];

export function scoreWriting(fixture, validated) {
  const better = validated.correctedAvailable ? validated.corrected : '';
  const matches = matchExpected(better, fixture.expected);
  const edits = validated.allCorrections ?? [];
  const ignored = (fixture.ignore ?? []).map((wrong) => ({ wrong, accepted: [], ignore: true }));
  const key = (edit) => `${edit.original.toLowerCase()}>${edit.corrected_sentence.toLowerCase()}`;
  const points = validated.corrections ?? [];
  return {
    id: fixture.id,
    found: matches.filter((item) => item.found).length,
    total: matches.length,
    missed: matches.filter((item) => !item.found).map((item) => item.wrong),
    // A sentence with expected errors that is still word for word the learner's.
    untouched: sentencesOf(fixture.text).filter((sentence) => fixture.expected.some(({ wrong }) => sentence.includes(wrong)) && better.includes(sentence)),
    outside: outsideExpectedEdits(fixture.text, better, [...fixture.expected, ...ignored]),
    // Fair extra fixes the fixture allows: not counted, but always listed.
    allowed: outsideExpectedEdits(fixture.text, better, fixture.expected),
    protectedChanges: [...(fixture.mustNotChange ?? []).filter((phrase) => !containsPhrase(better, phrase)),
      ...(fixture.ownLines ?? []).filter((line) => !better.split('\n').includes(line))],
    perfectEdits: fixture.perfect ? edits.map(key) : [],
    paragraphsKept: breaks(better) === breaks(fixture.text),
    duplicates: points.length - new Set(points.map(key)).size,
    edits: edits.map(({ original, corrected_sentence, explanation }) => ({ original, corrected_sentence, explanation })),
    points: points.map(key),
    organisation: validated.areas?.organisation?.score ?? null,
    organisationLow: Boolean(fixture.minOrganisation && (validated.areas?.organisation?.score ?? 0) < fixture.minOrganisation),
    content: validated.areas?.content?.score ?? null,
    // Task 49 · 3.2: under 100 words, Content stops at 3; from 100 it does not.
    capWrong: typeof fixture.capped === 'boolean' && (validated.contentCappedUnder100 !== fixture.capped
      || (fixture.capped && (validated.areas?.content?.score ?? 0) > 3)),
    scores: Object.values(validated.areas ?? {}).map((area) => area?.score ?? null),
    strengths: Object.values(validated.areas ?? {}).map((area) => area?.strength).filter(Boolean),
    note: validated.closingNote ?? null,
    lengthLine: validated.wordCountTip ?? null,
    tips: validated.taskTips ?? [],
    better,
  };
}

export function writingTables(results, runs) {
  const ids = [...new Set(results.map((item) => item.id))];
  const cell = (item) => !item ? '–' : item.error ? `error (${item.error})` : `${item.found}/${item.total}`;
  const list = (values) => values.length ? values.join('; ').replace(/\|/g, '/') : '–';
  const lines = ['## Writing evaluation (task 44)', '',
    `| Fixture | ${Array.from({ length: runs }, (_, i) => `Run ${i + 1}`).join(' | ')} | Missed (runs) | Untouched | Outside | Protected | Paragraphs | Duplicates |`,
    `| --- |${' --- |'.repeat(runs + 6)}`];
  for (const id of ids) {
    const rows = results.filter((item) => item.id === id && !item.error);
    const missed = rows.flatMap((item) => item.missed);
    const counted = [...new Set(missed)].map((word) => `${word} (${missed.filter((other) => other === word).length})`);
    const sum = (key) => rows.reduce((total, item) => total + item[key].length, 0);
    lines.push(`| ${id} | ${Array.from({ length: runs }, (_, i) => cell(results.find((item) => item.id === id && item.run === i + 1))).join(' | ')} | ${list(counted)} | ${sum('untouched')} | ${sum('outside') + sum('perfectEdits')} | ${sum('protectedChanges')} | ${rows.every((item) => item.paragraphsKept) ? 'kept' : 'CHANGED'} | ${rows.reduce((total, item) => total + item.duplicates, 0)} |`);
  }
  const good = results.filter((item) => !item.error);
  const found = good.reduce((sum, item) => sum + item.found, 0), total = good.reduce((sum, item) => sum + item.total, 0);
  const reasons = {};
  for (const item of good) for (const row of item.trace ?? []) for (const [reason, count] of Object.entries(row.dropped ?? {})) reasons[reason] = (reasons[reason] ?? 0) + count;
  lines.push('', `Overall: ${found}/${total} (${total ? Math.round(found / total * 1000) / 10 : 0}%). Low organisation score: ${good.filter((item) => item.organisationLow).length}. Wrong length cap: ${good.filter((item) => item.capWrong).length}. Calls with a failed pass: ${good.filter((item) => item.incomplete || item.verifierFailed).length}.`,
    '', `Dropped proposals by reason: ${Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([reason, count]) => `${reason} ${count}`).join(', ') || 'none'}.`);
  // Task 44b: always printed, so an extra edit can never go unseen.
  const line = (item, { before, after }, note = '') => `- ${item.id} run ${item.run}: ${before} → ${after}${note}`;
  const counted = (item, row) => (item.outside ?? []).some((other) => other.before === row.before && other.after === row.after);
  const outside = good.flatMap((item) => [
    ...(item.outside ?? []).map((row) => line(item, row)),
    ...(item.allowed ?? []).filter((row) => !counted(item, row)).map((row) => line(item, row, ' (allowed extra, not counted)')),
    ...(item.perfectEdits ?? []).filter(() => !(item.outside ?? []).length).map((edit) => `- ${item.id} run ${item.run}: ${edit} (perfect text)`),
  ]);
  lines.push('', '### Edits outside the expected list', '', ...(outside.length ? outside : ['None.']));
  return `${lines.join('\n')}\n`;
}
