import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyLimitMessage } from '../../lib/b1b2/usage-messages.mjs';

test('Task 49 · 7.4: one plain daily-limit message, and only free users see an upgrade hint', () => {
  const text = "You've used today's AI feedback. You can practise again tomorrow.";
  for (const tier of ['free', 'pilot', 'pro', 'staff']) {
    assert.equal(dailyLimitMessage(tier, false), text);
    assert.equal(dailyLimitMessage(tier, true).includes('upgrade'), tier === 'free');
  }
});
