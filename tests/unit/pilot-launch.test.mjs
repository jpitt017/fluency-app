import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('1: the Terms say the pilot is free, and every other section stays', () => {
  const terms = read('src/app/terms/page.tsx');
  assert.match(terms, /Fluency Studio is free during the pilot\. There is no payment\./);
  assert.doesNotMatch(terms, /Stripe|subscription|membership|billing|billed/i);
  for (const heading of ['1. Agreement to Terms', '2. Free Pilot', '3. AI-Generated Content &amp; Limitations', '4. User Conduct']) {
    assert.ok(terms.includes(heading), heading);
  }
  assert.match(terms, /<strong>Adults only:<\/strong>/);
});
