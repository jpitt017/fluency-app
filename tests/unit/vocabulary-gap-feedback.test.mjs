import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { markVocabularyAnswer } from '../../lib/curriculum/vocabulary-marking.mjs';
import {
  findMissingVocabularyExamples,
  formatMissingVocabularyExamples,
} from '../../scripts/check-vocabulary-examples.mjs';
import { highlightedWords, highlightSegments } from '../../lib/curriculum/example-highlight.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const bank = JSON.parse(read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'));

function firstSentence(text) {
  const clean = String(text ?? '').trim();
  const match = /^[\s\S]*?[.!?](?:\s|$)/.exec(clean);
  return match ? match[0].trim() : clean;
}

/** "Not quite. Not quite. The answer…" is the duplicate the learner saw. */
function repeatsFirstSentence(text) {
  const clean = String(text ?? '').trim();
  const first = firstSentence(clean);
  if (!first) return false;
  return clean.slice(first.length).includes(first);
}

test('V3-R1 has the requested example and pattern, revealed only with the answer', () => {
  const item = bank.weeks[2].typeTheWord.items.find((entry) => entry.id === 'V3-R1');
  assert.equal(item.example, 'My sister and I have a lot in common — we both love hiking.');
  assert.equal(item.pattern, 'have a lot / nothing / something in common with someone');
  const learner = read('lib/curriculum/vocabulary-exercise-projection.mjs');
  assert.doesNotMatch(learner, /typeTheWord:[\s\S]*example/, 'examples are not sent before the check');
});

test('no vocabulary feedback string repeats its first sentence', () => {
  const failures = [];
  for (const week of bank.weeks) {
    const answers = [];
    for (const item of week.match.items) {
      answers.push([item.id, item.meaning], [item.id, week.match.items.find((other) => other.id !== item.id).meaning]);
    }
    for (const item of week.text.items) {
      answers.push([item.id, item.key], [item.id, week.text.wordBox.find((word) => word !== item.key)]);
    }
    for (const item of [...week.chooseVerb, ...week.wordForms]) {
      answers.push([item.id, item.options[item.answer_index]], [item.id, item.options[(item.answer_index + 1) % item.options.length]]);
    }
    for (const item of week.typeTheWord.items) {
      answers.push([item.id, item.key], [item.id, 'a completely different answer'], [item.id, `${item.key}x`]);
    }
    for (const [id, answer] of answers) {
      const result = markVocabularyAnswer(week, id, answer);
      for (const [field, value] of Object.entries(result)) {
        if (typeof value === 'string' && repeatsFirstSentence(value)) {
          failures.push(`${id} ${field}: ${value}`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the example check lists any gap-fill item still waiting for an author', () => {
  const missing = findMissingVocabularyExamples(bank);
  const report = formatMissingVocabularyExamples(missing);
  // If an author adds an item without an example, CI must name it rather
  // than silently letting the gap-fill feedback go out without one.
  for (const entry of missing) {
    assert.equal(typeof entry.week, 'number');
    assert.match(entry.id, /^V\d+-/);
    assert.ok(report.includes(entry.id), entry.id);
  }
  assert.ok(!missing.some((entry) => entry.id === 'V3-R1'), 'the supplied example is present');

  const fixture = {
    weeks: [{
      week: 9,
      text: { items: [{ id: 'V9-T1' }] },
      typeTheWord: { items: [{ id: 'V9-R1', example: 'A complete example.' }, { id: 'V9-R2', example: '  ' }] },
    }],
  };
  const missingFixture = findMissingVocabularyExamples(fixture);
  assert.deepEqual(missingFixture.map((entry) => entry.id), ['V9-T1', 'V9-R2']);
  const fixtureReport = formatMissingVocabularyExamples(missingFixture);
  assert.match(fixtureReport, /V9-T1/);
  assert.match(fixtureReport, /V9-R2/);
  assert.doesNotMatch(fixtureReport, /V9-R1/);
});

test('the CI example check exits non-zero and lists missing item IDs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vocabulary-examples-'));
  try {
    const fixture = join(dir, 'bank.json');
    writeFileSync(fixture, JSON.stringify({
      weeks: [{
        week: 9,
        text: { items: [{ id: 'V9-T1' }] },
        typeTheWord: { items: [{ id: 'V9-R1' }] },
      }],
    }));
    const script = new URL('../../scripts/check-vocabulary-examples.mjs', import.meta.url);
    const result = spawnSync(process.execPath, [script.pathname, fixture], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /V9-T1/);
    assert.match(result.stderr, /V9-R1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every authored example bolds its key word or phrase', () => {
  for (const week of bank.weeks) {
    for (const item of [...week.text.items, ...week.typeTheWord.items]) {
      if (!item.example) continue;
      assert.ok(highlightedWords(item.example, item.key).length > 0, `${item.id}: ${item.example}`);
    }
  }
});

test('example highlighting survives inflections and words in between', () => {
  assert.deepEqual(
    highlightedWords("I'm slowly getting used to getting up at six.", 'get used to'),
    ['getting', 'used', 'to'],
  );
  assert.deepEqual(
    highlightedWords("Your speaking is much better — you've made a lot of progress this month.", 'make progress'),
    ['made', 'progress'],
  );
  assert.deepEqual(
    highlightedWords("I'm doing an online course to improve my computer skills.", 'improve my skills'),
    ['improve', 'skills'],
  );
  assert.deepEqual(
    highlightedWords('We took a guided tour of the old town.', 'take a guided tour'),
    ['took', 'a', 'guided', 'tour'],
  );
  const segments = highlightSegments('We took a guided tour of the old town.', 'take a guided tour');
  assert.equal(segments.map((segment) => segment.text).join(''), 'We took a guided tour of the old town.');
});

test('the R items keep their patterns and task-4 sentence lines', () => {
  const sentences = [];
  for (const week of bank.weeks) {
    for (const item of week.typeTheWord.items) {
      assert.equal(typeof item.pattern, 'string', item.id);
      assert.equal(typeof item.sentence, 'string', item.id);
      assert.match(item.sentence, /_{2,}/, item.id);
      assert.match(item.sentence, /\(= .+\)$/, item.id);
      sentences.push(item.id);
    }
  }
  assert.equal(sentences.length, 12);
});

test('spelling slips are with help; real meaning changes are not', () => {
  const week = bank.weeks[2];
  for (const [answer, feedback] of [
    ['have a lot in comon', 'Check the spelling: common.'],
    ['have a lot in comman', 'Check the spelling: common.'],
    ['have a lot in commomn', 'Check the spelling: common.'],
    ['have a lot common', 'Check the missing word: in.'],
    ['have a lot incommon', 'Check the spaces: have a lot in common.'],
  ]) {
    const marked = markVocabularyAnswer(week, 'V3-R1', answer);
    assert.equal(marked.correct, true, answer);
    assert.equal(marked.spelling, true, answer);
    assert.equal(marked.feedback, feedback, answer);
  }
  for (const answer of ['have nothing in common', 'have a lot to do', 'completely different']) {
    const marked = markVocabularyAnswer(week, 'V3-R1', answer);
    assert.equal(marked.correct, false, answer);
    assert.equal(marked.spelling, false, answer);
    assert.equal(marked.feedback, 'Not quite.', answer);
  }
});

test('the typed vocabulary feedback puts the answer before a quiet Saved tick', () => {
  const source = read('components/b1b2/VocabularyPractice.tsx');
  assert.match(source, /Your answer: \{shownAnswer\}/);
  assert.doesNotMatch(source, /You wrote: \{shownAnswer\}/);
  const answerAt = source.indexOf('Your answer: {shownAnswer}');
  const savedAt = source.indexOf('<SavedTick saved={savedAt} saving={busy} />');
  assert.ok(answerAt > 0 && savedAt > answerAt, 'Saved ✓ renders below the feedback');
  assert.doesNotMatch(source, /<SavedTick saved=\{savedAt\} error=/);
});
