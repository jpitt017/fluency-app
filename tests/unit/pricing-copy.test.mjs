import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Task 49 (7.66, points 2–5): the Pricing page claims only what the app does.
const page = readFileSync(new URL('../../src/app/pricing/page.tsx', import.meta.url), 'utf8');
const included = page.slice(page.indexOf('const INCLUDED = ['), page.indexOf('];', page.indexOf('const INCLUDED = [')));

test('the included list says daily AI feedback and practice conversations, not unlimited or real time', () => {
  assert.match(included, /'Daily AI speaking and writing feedback, and pronunciation practice'/);
  assert.match(included, /'Practice conversations with an AI partner, from B1 to B2'/);
  assert.doesNotMatch(included, /unlimited/i, 'AI feedback has a daily limit');
  assert.doesNotMatch(included, /real-time|role-play/i, 'conversations are turn by turn');
});

test('the included list drops the staff-only teacher console and the unchecked "every line" claim', () => {
  assert.doesNotMatch(included, /teacher console/i);
  assert.doesNotMatch(included, /every line/i);
  assert.equal((included.match(/^\s+'/gm) ?? []).length, 4);
});
