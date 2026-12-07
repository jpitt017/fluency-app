import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submissionSaveTarget } from '../../lib/b1b2/writing-save-target.mjs';

test('a free Labs draft (no week, no task) is saved as a Labs row, with no week', () => {
  const target = submissionSaveTarget({ syllabusWeek: null, taskId: '', source: 'labs' });
  assert.equal(target.save, true);
  assert.deepEqual(target.columns, { source: 'labs' });
  assert.equal(target.draftSource, 'labs');
  assert.equal(target.draftWeekNumber, null);
});

test('a syllabus week draft keeps its week number and source', () => {
  const target = submissionSaveTarget({ syllabusWeek: 4, taskId: '', source: undefined });
  assert.equal(target.save, true);
  assert.deepEqual(target.columns, { week_number: 4, source: 'week' });
  assert.equal(target.draftSource, 'week');
  assert.equal(target.draftWeekNumber, 4);
});

test('a lesson draft on a week keeps source lesson', () => {
  const target = submissionSaveTarget({ syllabusWeek: 2, source: 'lesson' });
  assert.deepEqual(target.columns, { week_number: 2, source: 'lesson' });
  assert.equal(target.draftSource, 'lesson');
});

test('an old-course task keeps the task-only row as before', () => {
  const target = submissionSaveTarget({ taskId: 'task-1', syllabusWeek: null, source: undefined });
  assert.equal(target.save, true);
  assert.deepEqual(target.columns, { task_id: 'task-1' });
  assert.equal(target.draftSource, 'week');
});

test('no week, no task and no Labs source is not saved', () => {
  assert.deepEqual(submissionSaveTarget({ syllabusWeek: null, taskId: '', source: undefined }), { save: false });
  assert.deepEqual(submissionSaveTarget({ syllabusWeek: null, taskId: '', source: 'week' }), { save: false });
});

test('a week number is never attached to a free Labs row', () => {
  const target = submissionSaveTarget({ syllabusWeek: null, taskId: '', source: 'labs' });
  assert.equal('week_number' in target.columns, false);
});
