import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACTION_BUTTON_CLASS,
  ACTION_ROW_CLASS,
  SECONDARY_ACTION_BUTTON_CLASS,
} from '../../lib/curriculum/week-tasks.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/**
 * 44 × 44 px is the smallest comfortable finger target; both classes are used
 * for the main actions (Check, Save, Next, Finish, Start) at every width.
 */
test('the shared main actions are at least 44 × 44 px', () => {
  for (const [name, value] of Object.entries({ ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS })) {
    assert.match(value, /\bmin-h-11\b/, `${name} needs a 44 px minimum height`);
    assert.match(value, /\bmin-w-11\b/, `${name} needs a 44 px minimum width`);
    assert.match(value, /\btext-sm font-semibold\b/, `${name} must keep the same readable label`);
  }
  // Both are the same shape; only the fill differs.
  for (const shared of ['rounded-lg', 'px-4', 'py-2', 'items-center', 'justify-center', 'disabled:bg-white', 'disabled:text-ink-soft']) {
    assert.ok(ACTION_BUTTON_CLASS.includes(shared), `primary is missing ${shared}`);
    assert.ok(SECONDARY_ACTION_BUTTON_CLASS.includes(shared), `secondary is missing ${shared}`);
  }
});

test('every main action row uses the same spacing', () => {
  assert.match(ACTION_ROW_CLASS, /flex flex-wrap items-center gap-2/);
  for (const file of [
    'components/b1b2/GrammarPractice.tsx',
    'components/b1b2/VocabularyPractice.tsx',
    'components/b1b2/GapText.tsx',
    'components/b1b2/WeekInputTask.tsx',
    'components/b1b2/ParticipleSession.tsx',
    'components/b1b2/SentenceBox.tsx',
    'components/b1b2/PracticeFeedback.tsx',
  ]) {
    assert.match(read(file), /ACTION_ROW_CLASS/, `${file} does not use the shared action row`);
  }
});

test('no page grows its own copy of the main button style', () => {
  // A hand-written indigo main button drifts in radius, padding or height.
  const ownButton = /className="[^"]*\bbg-indigo-700\b[^"]*\bpx-\d+(?:\.\d+)?\b[^"]*"/;
  for (const file of [
    'components/b1b2/GrammarPractice.tsx',
    'components/b1b2/VocabularyPractice.tsx',
    'components/b1b2/GapText.tsx',
    'components/b1b2/WeekInputTask.tsx',
    'components/b1b2/ParticipleSession.tsx',
    'components/b1b2/ParticipleLabs.tsx',
    'components/b1b2/ErrorReviewStudio.tsx',
    'components/b1b2/SentenceBox.tsx',
    'components/b1b2/PersonalSentenceBox.tsx',
    'components/b1b2/WeekSpeakingSupport.tsx',
    'components/labs/WritingLab.tsx',
  ]) {
    assert.doesNotMatch(read(file), ownButton, `${file} still writes its own main button`);
  }
});
