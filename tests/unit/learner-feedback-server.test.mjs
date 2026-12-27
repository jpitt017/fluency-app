import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';


test('rewrite marking is guarded by the shared deterministic contract', () => {
  const route = readFileSync(new URL('../../src/app/api/week/sentence/route.ts', import.meta.url), 'utf8');
  assert.match(route, /matchesRewriteAnswer/);
  // The AI never writes a correction here: a wrong answer shows the authored one.
  assert.match(route, /decideOpenAnswer/);
  assert.match(route, /corrected: authoredCorrect \|\| answer/);
  assert.match(route, /correctSentenceFor/);
});
