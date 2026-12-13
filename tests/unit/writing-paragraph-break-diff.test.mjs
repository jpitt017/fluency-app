import test from 'node:test';
import assert from 'node:assert/strict';
import { diffWords } from '../../lib/b1b2/writing-feedback-quality.mjs';

test('F6: diffWords preserves paragraph breaks as tokens', () => {
  const before = 'First paragraph.\n\nSecond paragraph now.';
  const after = 'First paragraph.\n\nSecond paragraph today.';
  const diff = diffWords(before, after);
  assert.ok(diff.some((t) => t.text === '\n\n'), 'paragraph break token must be preserved');
  // Reconstructed "after" (same + added) should keep the paragraph break.
  const rebuilt = diff.filter((t) => t.type !== 'removed').map((t) => t.text).join(' ').replace(/ \n\n /g, '\n\n').replace(/ \n /g, '\n');
  assert.ok(rebuilt.includes('\n\n'), 'rebuilt text keeps paragraph break');
});

test('F6: diffWords preserves single newlines', () => {
  const before = 'Line one\nLine two';
  const after = 'Line one\nLine two changed';
  const diff = diffWords(before, after);
  assert.ok(diff.some((t) => t.text === '\n'), 'single newline token must be preserved');
});
