/** Task 49 · Phase 4: speaking feedback never teaches from a misheard word. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { likelyMisheardWords } from '../../lib/b1b2/misheard-words.mjs';
import { withUnclearWordsKept } from '../../lib/b1b2/unclear-words.mjs';
import { flagHardWords, unclearWords } from '../../lib/b1b2/pronunciation-flags.mjs';
import { soundTips } from '../../lib/b1b2/speaking-feedback.mjs';
import { TRANSCRIPTION_BACKUP_ENDPOINT, transcriptionBackupLog, transcriptionBackupSummary } from '../../lib/b1b2/transcription-backup.mjs';
import { FALLBACK_REASONS } from '../../lib/b1b2/learner-transcription.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const ipaLookup = (word) => `/${word}/`;
const heard = (...pairs) => ({ words: pairs.map(([word, probability]) => ({ word, probability })) });

test('4.1: a word is flagged only when both tries mishear it', () => {
  const first = heard(['vegetable', 0.1], ['station', 0.2], ['garden', 0.95]);
  const transcript = 'The vegetable garden is near the station.';
  const unclear = unclearWords({ result: first, transcript });
  assert.deepEqual(unclear, ['vegetable', 'station']);
  assert.deepEqual(flagHardWords({ result: first, transcript, ipaLookup }), [], 'nothing after one try');

  const second = heard(['vegetable', 0.1], ['station', 0.95], ['garden', 0.1]);
  const flags = flagHardWords({ result: second, transcript, ipaLookup, firstTryUnclear: unclear });
  assert.deepEqual(flags.map((flag) => flag.word), ['vegetable'], 'clear on one of the two tries is not a problem');
});

test('4.1: a word the transcript may have misheard gets no sound tip', () => {
  const transcript = 'I think books help.';
  assert.equal(soundTips(transcript).some((tip) => tip.word === 'think'), true);
  const excludeWords = unclearWords({ result: heard(['think', 0.1]), transcript });
  assert.equal(soundTips(transcript, { excludeWords }).some((tip) => tip.word === 'think'), false);
});

test('4.1: the weekly check saves try 1 and compares try 2; Practice never flags a word', () => {
  const weekly = read('src/app/api/week/speaking/check/route.ts');
  assert.match(weekly, /unclearWords: unclear \}/);
  assert.match(weekly, /feedback\?\.pronunciation\?\.unclearWords/);
  assert.match(weekly, /ipaLookup: ipaForWord,\s*firstTryUnclear,/);
  assert.doesNotMatch(read('src/app/api/speaking/evaluate/route.ts'), /firstTryUnclear/);
  assert.doesNotMatch(read('components/b1b2/SpeakingFeedbackDetails.tsx'), /unclearWords/, 'never shown');
});

test('4.2: the misheard list is trusted only for content words that were in the transcript', () => {
  const said = 'Every morning I read the tooth on my phone and I have went home.';
  assert.deepEqual(likelyMisheardWords(['Tooth'], said), ['tooth']);
  assert.deepEqual(likelyMisheardWords(['have', 'went', 'the', 'pigeon', 'on my phone', 7, null], said), []);
  assert.deepEqual(likelyMisheardWords(['every', 'morning', 'read', 'tooth', 'phone', 'home'], said), [], 'a guessing model is ignored');
  assert.deepEqual(likelyMisheardWords('tooth', said), []);
});

test('4.2: only a change to the misheard word is dropped, not a real fix beside it', () => {
  assert.equal(withUnclearWordsKept('I read the tooth', 'I read the news', ['tooth']).text, 'I read the tooth');
  assert.equal(withUnclearWordsKept('I readed the tooth', 'I read the news', ['tooth']).text, 'I read the tooth');
  assert.equal(withUnclearWordsKept('I read the tooth', 'I read the news', []).text, 'I read the news');
});

test('4.3: each use of the Whisper backup is one log row with its reason, and no transcript', () => {
  assert.equal(transcriptionBackupLog({ provider: 'gemini', fallbackReason: null }), null);
  assert.equal(transcriptionBackupLog({ provider: 'whisper', fallbackReason: null }), null, 'Whisper as the main service is not a backup');
  assert.equal(transcriptionBackupLog(null), null);
  const row = transcriptionBackupLog({ text: 'private words', provider: 'whisper', fallbackReason: 'timeout', timings: { totalMs: 812 } });
  assert.deepEqual(row, { endpoint: TRANSCRIPTION_BACKUP_ENDPOINT, model: 'whisper-large-v3-turbo', statusCode: 200, latencyMs: 812, errorMessage: 'backup:timeout' });

  assert.equal(transcriptionBackupSummary([]), '0');
  assert.equal(transcriptionBackupSummary([{ error_message: 'backup:timeout' }, { error_message: 'backup:gemini_error' }, { error_message: 'backup:timeout' }]), '3 (too slow: 2, Google error: 1)');
  for (const reason of FALLBACK_REASONS) assert.doesNotMatch(transcriptionBackupSummary([{ error_message: `backup:${reason}` }]), /other/, reason);
});

test('4.3: every recording route logs the backup, and the Teacher Console shows the count', () => {
  for (const file of ['src/app/api/week/speaking/check/route.ts', 'src/app/api/speaking/evaluate/route.ts', 'src/app/api/speaking/part3/turn/route.ts', 'lib/b1b2/transcription.ts']) {
    assert.match(read(file), /await logTranscriptionBackup\(/, file);
  }
  assert.match(read('src/app/teacher/page.tsx'), /Backup transcription \(Whisper\) used in the last 30 days/);
});
