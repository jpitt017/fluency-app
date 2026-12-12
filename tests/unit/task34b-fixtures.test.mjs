import test from 'node:test';
import assert from 'node:assert/strict';
import { F6, F7, F8 } from '../fixtures/speaking/task34b.mjs';

test('live retest fixtures retain every expected source span', () => {
  for (const [fixture, count] of [[F6, 11], [F7, 12], [F8, 9]]) {
    assert.equal(fixture.expected.length, count);
    for (const [original, ...alternatives] of fixture.expected) {
      assert.ok(fixture.transcript.includes(original), `Missing source: ${original}`);
      assert.ok(alternatives.length && alternatives.every(Boolean), `Missing correction: ${original}`);
    }
  }
});

test('misheard names are protected rather than counted as corrections', () => {
  for (const name of F7.protectedNames) {
    assert.ok(F7.transcript.includes(name));
    assert.ok(F7.expected.every(([source]) => !source.includes(name)));
  }
});
