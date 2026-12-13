import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agreementReply } from '../../lib/b1b2/part3-partner-behaviour.mjs';

test('E2: agreement nudges for a second option when goal needs two and only one was picked', () => {
  const reply = agreementReply({
    transcript: "Yes, let's agree on a board game evening.",
    messages: [],
    options: ['a board game evening', 'a film night', 'a cooking class'],
    decisionTask: 'Pick the best two options for the group.',
  });
  const text = String(reply ?? '').toLowerCase();
  assert.equal(/second|another|which other|two|also choose/.test(text), true, `expected nudge for second option, got: ${text}`);
});

test('E3: Part 3 feedback shows "Next time you discuss, try these…" once (no generic Fix these label)', () => {
  const details = readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8');
  assert.match(details, /Next time you discuss, try these…/);
  // Part 3 section is guarded to avoid duplicate generic fix block.
  assert.match(details, /!isPart3Feedback/);
});
