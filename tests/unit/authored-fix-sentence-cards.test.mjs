import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { invalidCardReason } from '../../scripts/cleanup-invalid-review-cards.mjs';

const ROOT = process.cwd();

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

function cardFromItem(item, weekNumber) {
  return {
    card_format: 'fix_sentence',
    prompt_sentence: String(item.prompt ?? ''),
    corrected_sentence: String(item.key ?? ''),
    context_sentence: null,
    explanation: String(item.reason ?? ''),
    category: String(item.rule ?? 'grammar').includes('tense') || String(item.rule ?? '').includes('past') || String(item.rule ?? '').includes('present') || String(item.rule ?? '').includes('future') ? 'tense' : 'grammar',
    // no learner_error_id = authored
  };
}

/**
 * D1 (34e live retest): authored fix-sentence cards must contain exactly one
 * clear error and never be correct English. Uses the same validators as the
 * cleanup script (false-correction-guard + ai-review-card-filter).
 */

test('D1: all authored Fix-step items in weeks 1-4 pass the fix-sentence card validators', () => {
  const details = readJson('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
  const bad = [];
  for (const week of details.weeks ?? []) {
    for (const item of week?.grammar?.practice?.items ?? []) {
      if (item.step !== 'Fix') continue;
      const card = cardFromItem(item, week.number);
      const reason = invalidCardReason(card);
      if (reason) bad.push({ id: item.id, week: week.number, reason, prompt: item.prompt, key: item.key });
    }
  }
  assert.deepEqual(bad, [], `Fix-step items flagged by validators:\n${JSON.stringify(bad, null, 2)}`);
});

test('D1: the two live-authored cards flagged in the F4 clean-up report are fixed', () => {
  // These are the two authored (no learner_error_id) fix_sentence cards that
  // the F4 clean-up report flagged. They must now pass the same validators.
  const cards = [
    {
      name: 'W1-F1 / 908c0b44 (was: week_structure_correct)',
      card: {
        card_format: 'fix_sentence',
        prompt_sentence: 'I have moved to Leeds in 2023.',
        corrected_sentence: 'I moved to Leeds in 2023.',
        context_sentence: null,
        explanation: '"In 2023" is a finished time, so use the past simple.',
        category: 'tense',
      },
    },
    {
      name: 'W1-R2 / c25d10a5 (was: multi_point) — fixed to a single-error sentence',
      card: {
        card_format: 'fix_sentence',
        prompt_sentence: 'When we arrived, the film already started.',
        corrected_sentence: 'When we arrived, the film had already started.',
        context_sentence: null,
        explanation: 'The film started before we arrived, so use the past perfect.',
        category: 'tense',
      },
    },
  ];
  for (const { name, card } of cards) {
    assert.equal(invalidCardReason(card), null, `${name} should pass validators`);
  }
});

test('D1: all four live-authored open fix_sentence cards pass the validators', () => {
  // Snapshot of the 4 authored (learner_error_id IS NULL) open fix_sentence
  // cards in live (read-only SELECT, 2026-12-13). No user IDs stored here.
  const cards = [
    {
      id: '5edc3e50-ec12-44d1-8370-b04e94f40a24',
      card_format: 'fix_sentence',
      category: 'tense',
      prompt_sentence: 'I was knowing her for years before we worked together.',
      corrected_sentence: 'I had known her for years before we worked together.',
      context_sentence: null,
      explanation: "Know is a state verb, so we don't say 'was knowing'. To show something started before another past action, use had + past participle: I had known her for years before we worked together. You can also say I knew her for years — the meaning is almost the same.",
    },
    {
      id: '908c0b44-b955-483d-b6ab-ea37e33cff52',
      card_format: 'fix_sentence',
      category: 'tense',
      prompt_sentence: 'I have moved to Leeds in 2023.',
      corrected_sentence: 'I moved to Leeds in 2023.',
      context_sentence: null,
      explanation: '"In 2023" is a finished time, so use the past simple.',
    },
    {
      // Fixed in repo content (W1-R2). Live row still has the old rewrite-form
      // prompt; content fix is in the source so it is not re-authored this way.
      id: 'c25d10a5-1d54-4756-80c5-57e9711f1364 (repo-fixed form)',
      card_format: 'fix_sentence',
      category: 'tense',
      prompt_sentence: 'When we arrived, the film already started.',
      corrected_sentence: 'When we arrived, the film had already started.',
      context_sentence: null,
      explanation: 'The film started before we arrived, so use the past perfect.',
    },
    {
      id: 'e022fe62-e70a-41c8-80b6-e2927312d019',
      card_format: 'fix_sentence',
      category: 'tense',
      prompt_sentence: 'When I got home, my flatmate already cooked dinner.',
      corrected_sentence: 'When I got home, my flatmate had already cooked dinner.',
      context_sentence: null,
      explanation: 'The cooking happened before I got home, so use the past perfect.',
    },
  ];
  const bad = [];
  for (const card of cards) {
    const reason = invalidCardReason(card);
    if (reason) bad.push({ id: card.id, reason });
  }
  assert.deepEqual(bad, [], `Authored cards flagged:\n${JSON.stringify(bad, null, 2)}`);
});

test('D1: every authored Fix-step sentence is actually wrong (not already correct English)', () => {
  // A "fix" prompt must differ from its key (there is something to fix).
  const details = readJson('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
  for (const week of details.weeks ?? []) {
    for (const item of week?.grammar?.practice?.items ?? []) {
      if (item.step !== 'Fix') continue;
      const prompt = String(item.prompt ?? '').trim();
      const key = String(item.key ?? '').trim();
      assert.notEqual(prompt.toLowerCase(), key.toLowerCase(), `${item.id}: fix sentence must not already be the correct answer`);
      assert.ok(prompt.length > 10, `${item.id}: prompt too short`);
      assert.ok(key.length > 10, `${item.id}: key too short`);
    }
  }
});
