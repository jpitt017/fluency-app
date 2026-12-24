import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const MODEL = 'https://example.supabase.co/storage/v1/object/public/course-audio/weeks-01-04/ai-trial/speaking-week-1-model.mp3';
const CLIP = MODEL.replace('model', 'shadowing-1');

const cacheOptions = [];
const { projectWeekAudio } = await loadAppModule('lib/curriculum/syllabus-cache.ts', {
  'next/cache': { unstable_cache: (fn, keys, options) => { cacheOptions.push({ keys, options }); return fn; } },
  '@/utils/supabase/admin': { createAdminSupabase: () => null },
});

test('the projection keeps the clip addresses and drops every other field', () => {
  const result = projectWeekAudio({
    title: 'old title', canDo: 'old can-do', answer: 'secret',
    speaking: {
      prompt: 'old prompt', cueCard: 'old cue card', model: 'secret', audioUrl: MODEL,
      shadowingChunks: [
        { chunk: 'A short line', listenFor: 'old note', audioUrl: CLIP, key: 'secret' },
        { chunk: 'A line without a clip', listenFor: 'old note' },
      ],
    },
    writing: { prompt: 'old prompt', modelAnswer: 'secret' },
    grammar: { practice: { items: [{ key: 'secret', accepted: ['secret'], reason: 'secret' }] } },
  });
  assert.deepEqual(result, { modelAudioUrl: MODEL, sentenceAudio: { 'A short line': CLIP } });
});

test('a missing, revoked or damaged row gives no clips, not an error', () => {
  const none = { modelAudioUrl: null, sentenceAudio: {} };
  for (const payload of [null, undefined, 'text', [], {}, { speaking: null }, { speaking: { shadowingChunks: 'x' } },
    { speaking: { audioUrl: 'javascript:alert(1)', shadowingChunks: [null, { chunk: 'A', audioUrl: '' }] } }]) {
    assert.deepEqual(projectWeekAudio(payload), none);
  }
});

test('the one syllabus cache lasts an hour and does not reuse the old cached text', () => {
  assert.equal(cacheOptions.length, 1);
  assert.equal(cacheOptions[0].options.revalidate, 3600);
  assert.deepEqual(cacheOptions[0].keys, ['learner-week-audio-v1']);
});
