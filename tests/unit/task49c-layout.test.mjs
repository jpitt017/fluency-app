import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OPTION_STATE_TEXT, optionState } from '../../lib/curriculum/option-state.mjs';
import { normalizeErrorPage } from '../../lib/observability/error-labels.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('7.49: before Check an answer card shows only what the learner chose', () => {
  assert.equal(optionState({ option: 'made', selected: '' }), 'idle');
  assert.equal(optionState({ option: 'made', selected: 'made' }), 'selected');
  // Even with a key in hand, nothing shows until the item is checked.
  assert.equal(optionState({ option: 'have made', selected: 'made', correctAnswer: 'have made' }), 'idle');
});

test('7.49: after Check the cards show right, wrong and the right answer', () => {
  const wrong = { selected: 'made', checked: true, correct: false, correctAnswer: 'have made' };
  assert.equal(optionState({ option: 'made', ...wrong }), 'wrong');
  assert.equal(optionState({ option: 'have made', ...wrong }), 'answer');
  assert.equal(optionState({ option: 'had made', ...wrong }), 'other');
  assert.equal(optionState({ option: 'made', selected: 'made', checked: true, correct: true, correctAnswer: 'made' }), 'correct');
  assert.equal(optionState({ option: 'have made', selected: 'made', checked: true, correct: true, correctAnswer: 'made' }), 'other');
  assert.equal(optionState({ option: 'It’s new.', selected: 'x', checked: true, correct: false, correctAnswer: "it's new" }), 'answer', 'quotes and full stops do not hide the right card');
  for (const text of Object.values(OPTION_STATE_TEXT)) assert.ok(text.length > 0, 'the result is in words too');
});

test('7.49: answer cards are real radio buttons at least 44 px high', () => {
  const cards = read('components/b1b2/OptionCards.tsx');
  assert.match(cards, /type="radio"/);
  assert.match(cards, /<label className=\{`flex min-h-12/);
  assert.match(cards, /aria-describedby=/);
});

test('7.54: every colour role is in the theme and in the design notes', () => {
  const css = read('src/app/globals.css');
  const notes = read('docs/DESIGN_TOKENS.md');
  for (const role of ['primary', 'success', 'error', 'warning', 'info', 'word-new', 'word-known', 'ink', 'line']) {
    assert.match(css, new RegExp(`--color-${role}:`), role);
    assert.ok(notes.includes(`\`${role}\``), `${role} is written down`);
  }
  for (const [name, rem] of [['title', 1.75], ['heading', 1.375], ['subheading', 1.125], ['body', 1.0625], ['small', 0.875]]) {
    assert.match(css, new RegExp(`--text-${name}: ${rem}rem;`));
  }
  assert.match(css, /color-scheme: only light;/, '7.73: no part turns dark by itself');
});

test('7.51: Sign out and the report button are in the menu, and nothing floats', () => {
  const header = read('components/b1b2/AppHeader.tsx');
  assert.match(header, /id="account-menu"/);
  assert.match(header, /<ReportProblemButton/);
  assert.match(header, /<SignOutButton \/>/);
  assert.doesNotMatch(read('components/b1b2/IssueReporter.tsx'), /Problem\? Tell us|fixed bottom/);
  assert.match(read('src/app/week/[n]/[task]/page.tsx'), /<ReportProblemButton/);
});

test('an error on a task page is grouped under the week page', () => {
  assert.equal(normalizeErrorPage('/week/3/speaking'), normalizeErrorPage('/week/3'));
});
