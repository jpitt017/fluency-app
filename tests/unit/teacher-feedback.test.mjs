import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FEEDBACK_ERROR_CATEGORIES,
  MAX_FEEDBACK_COMMENT,
  MAX_FEEDBACK_MISTAKES,
  feedbackAge,
  feedbackTargetForRecord,
  groupFeedbackByTarget,
  isFeedbackTarget,
  normalizeTeacherComment,
  normalizeTeacherMistakes,
  recordingTargetKey,
  teacherFeedbackHeading,
  unseenTeacherFeedbackCount,
} from '../../lib/b1b2/teacher-feedback.mjs';

test('a comment is trimmed and capped at 500 characters, and over-length is reported not truncated', () => {
  assert.deepEqual(normalizeTeacherComment('  Nice work on the past simple.  '), {
    ok: true,
    comment: 'Nice work on the past simple.',
  });
  assert.equal(normalizeTeacherComment('   ').ok, false);
  assert.equal(normalizeTeacherComment(undefined).ok, false);

  const exact = 'a'.repeat(MAX_FEEDBACK_COMMENT);
  assert.deepEqual(normalizeTeacherComment(exact), { ok: true, comment: exact });

  const tooLong = 'a'.repeat(MAX_FEEDBACK_COMMENT + 5);
  const rejected = normalizeTeacherComment(tooLong);
  assert.equal(rejected.ok, false);
  // The teacher must be told the length, not silently lose the ending.
  assert.match(rejected.error, /505/);
  assert.match(rejected.error, /500/);
});

test('at most two review-worthy mistakes, each with a real correction', () => {
  const ok = normalizeTeacherMistakes([
    { original: 'I have 25 years', corrected: 'I am 25 years old', category: 'word_choice' },
    { original: 'He go to work', corrected: 'He goes to work', category: 'tense', explanation: 'Third person -s.' },
  ]);
  assert.equal(ok.ok, true);
  assert.equal(ok.mistakes.length, 2);
  assert.equal(ok.mistakes[1].explanation, 'Third person -s.');

  assert.equal(normalizeTeacherMistakes(undefined).mistakes.length, 0);
  assert.equal(normalizeTeacherMistakes([]).mistakes.length, 0);

  const three = normalizeTeacherMistakes(
    Array.from({ length: MAX_FEEDBACK_MISTAKES + 1 }, (_, i) => ({
      original: `bad ${i}`,
      corrected: `good ${i}`,
      category: 'other',
    })),
  );
  assert.equal(three.ok, false);
  assert.match(three.error, /at most 2/);

  assert.equal(normalizeTeacherMistakes([{ original: 'x', corrected: '', category: 'other' }]).ok, false);
  assert.equal(normalizeTeacherMistakes([{ original: 'x', corrected: 'y', category: 'made_up' }]).ok, false);
  assert.equal(normalizeTeacherMistakes([{ original: 'x'.repeat(301), corrected: 'y', category: 'other' }]).ok, false);
  assert.equal(normalizeTeacherMistakes('nope').ok, false);
});

test('a "correction" identical to the original never becomes a Review card', () => {
  const result = normalizeTeacherMistakes([
    { original: 'He goes to work', corrected: 'he goes to work', category: 'tense' },
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.mistakes, []);
});

test('every ticked category is one the database accepts', () => {
  for (const category of FEEDBACK_ERROR_CATEGORIES) {
    const result = normalizeTeacherMistakes([{ original: 'a b', corrected: 'a c', category }]);
    assert.equal(result.ok, true, category);
  }
});

test('targets map to the four kinds of work a teacher reviews', () => {
  assert.deepEqual(
    ['writing', 'take', 'attempt', 'part3'].map((t) => [t, isFeedbackTarget(t)]),
    [['writing', true], ['take', true], ['attempt', true], ['part3', true]],
  );
  assert.equal(isFeedbackTarget('checkpoint'), false);
  assert.equal(isFeedbackTarget(undefined), false);

  assert.equal(feedbackTargetForRecord('writing', null), 'writing');
  assert.equal(feedbackTargetForRecord('speaking', 'part3'), 'part3');
  assert.equal(feedbackTargetForRecord('speaking', 'take'), 'take');
  assert.equal(feedbackTargetForRecord('speaking', null), 'attempt');
});

test('the learner sees the teacher by name, with a sane fallback', () => {
  assert.equal(teacherFeedbackHeading('James'), 'Teacher feedback from James');
  assert.equal(teacherFeedbackHeading('  James  '), 'Teacher feedback from James');
  assert.equal(teacherFeedbackHeading(''), 'Teacher feedback from your teacher');
  assert.equal(teacherFeedbackHeading(null), 'Teacher feedback from your teacher');
});

test('the unread badge compares against one marker, never a per-row flag', () => {
  const feedback = [
    { createdAt: '2026-12-01T10:00:00.000Z' },
    { createdAt: '2026-12-03T10:00:00.000Z' },
    { createdAt: '2026-12-05T10:00:00.000Z' },
    { createdAt: 'not a date' },
  ];
  assert.equal(unseenTeacherFeedbackCount(feedback, null), 3);
  assert.equal(unseenTeacherFeedbackCount(feedback, '2026-12-01T10:00:00.000Z'), 2);
  assert.equal(unseenTeacherFeedbackCount(feedback, '2026-12-06T00:00:00.000Z'), 0);
  assert.equal(unseenTeacherFeedbackCount([], null), 0);
  // Feedback written after the marker counts as new even by a second.
  assert.equal(unseenTeacherFeedbackCount([{ createdAt: '2026-12-05T10:00:01.000Z' }], '2026-12-05T10:00:00.000Z'), 1);
});

test('ages read the way a learner expects', () => {
  const now = new Date('2026-12-07T12:00:00.000Z');
  assert.equal(feedbackAge('2026-12-07T11:59:30.000Z', now), 'just now');
  assert.equal(feedbackAge('2026-12-07T11:58:00.000Z', now), '2 minutes ago');
  assert.equal(feedbackAge('2026-12-07T11:00:00.000Z', now), '1 hour ago');
  assert.equal(feedbackAge('2026-12-05T12:00:00.000Z', now), '2 days ago');
  assert.equal(feedbackAge('2026-11-20T12:00:00.000Z', now), '2 weeks ago');
  assert.equal(feedbackAge('nonsense', now), '');
});

test('feedback groups by the piece of work it describes', () => {
  const grouped = groupFeedbackByTarget([
    { targetKey: 'writing:1', comment: 'first' },
    { targetKey: 'writing:1', comment: 'second' },
    { targetKey: 'part3:9', comment: 'third' },
    { targetKey: undefined, comment: 'ignored' },
  ]);
  assert.equal(grouped.get('writing:1').length, 2);
  assert.equal(grouped.get('part3:9').length, 1);
  assert.equal(grouped.size, 2);
});

test('a saved recording points at the row its teacher comment is about', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  assert.equal(recordingTargetKey(`/api/week/speaking/take/${id}`), `take:${id}`);
  assert.equal(recordingTargetKey(`/api/speaking/part3/recording/${id}`), `part3:${id}`);
  assert.equal(recordingTargetKey(`/api/checkpoints/recording/${id}`), `attempt:${id}`);
  // A legacy two-part route has no single row to comment on, and an empty URL
  // means the Labs audio was never reachable in the first place.
  assert.equal(recordingTargetKey('/api/week/speaking/recording/abc/first'), null);
  assert.equal(recordingTargetKey(''), null);
  assert.equal(recordingTargetKey(null), null);
  assert.equal(recordingTargetKey('/api/week/speaking/take/not-a-uuid'), null);
});
