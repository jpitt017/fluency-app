import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';


test('rewrite marking is guarded by the shared deterministic contract', () => {
  const route = readFileSync(new URL('../../src/app/api/week/sentence/route.ts', import.meta.url), 'utf8');
  assert.match(route, /matchesRewriteAnswer/);
  assert.match(route, /correctionMatchesKey/);
  assert.match(route, /correctSentenceFor/);
});
