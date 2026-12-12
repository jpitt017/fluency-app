import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyLimitMessage } from '../../lib/b1b2/usage-messages.mjs';

test('the daily limit message says when the allowance returns, and only free users see an upgrade hint', () => {
  // Task 34c · E2: the old wording ("You can use the AI again tomorrow") did not
  // say when the allowance actually comes back, so every tier now names the
  // Spain-midnight reset.
  const text = "You've done a lot of practice today! It resets just after midnight, Spain time.";
  for (const tier of ['free', 'pilot', 'pro', 'staff']) {
    assert.equal(dailyLimitMessage(tier, false), text);
    assert.equal(dailyLimitMessage(tier, true).includes('upgrade'), tier === 'free');
  }
});

test('the message counts the hours until the reset when the usage RPC reports them', () => {
  assert.match(dailyLimitMessage('free', false, 3600), /in about 1 hour\)/);
  assert.match(dailyLimitMessage('free', false, 3600 * 5), /in about 5 hours\)/);
  // A reset a few minutes away still rounds up to an hour rather than "0 hours".
  assert.match(dailyLimitMessage('free', false, 120), /in about 1 hour\)/);
  // No usable retry value: the message still names the reset, without a count.
  assert.equal(dailyLimitMessage('free', false, null), "You've done a lot of practice today! It resets just after midnight, Spain time.");
});
