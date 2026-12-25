import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { checksRemainingMessage } from '../../lib/curriculum/learner-messages.mjs';
import { publicSpeakingSupport, phrasesUsed, splitHighlightedText, validSupportNotes } from '../../lib/curriculum/speaking-support.mjs';

const require = createRequire(import.meta.url);
const support = require('../../supabase-b1-b2/content/curriculum/speaking-support-weeks-01-04.json');
const details = require('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

for (const item of support.weeks) {
  test(`Week ${item.week} projects only the minimal planning notes before the first recording`, () => {
    const projected = publicSpeakingSupport(item);
    assert.deepEqual(projected, { planNotes: item.planNotes });
    assert.equal(Object.hasOwn(projected, 'retryGoal'), false);
    assert.equal(Object.hasOwn(item, 'retryGoal'), false);
    assert.equal(Object.hasOwn(projected, 'focusQuestion'), false);
    assert.equal(Object.hasOwn(projected, 'noticePhrases'), false);
    assert.equal(Object.hasOwn(projected, 'answerIndex'), false);
    assert.equal(Object.hasOwn(projected, 'voice'), false);
  });

  test(`Week ${item.week} useful phrases are exact substrings of the model`, () => {
    const model = details.weeks.find((week) => week.number === item.week).speaking.model;
    for (const phrase of item.noticePhrases) {
      assert.ok(model.toLocaleLowerCase('en-GB').includes(phrase.toLocaleLowerCase('en-GB')), `${phrase} must be present verbatim`);
    }
    for (const phrase of item.distractors) {
      assert.ok(!model.toLocaleLowerCase('en-GB').includes(phrase.toLocaleLowerCase('en-GB')), `${phrase} must be a distractor`);
    }
  });
}

test('phrase matching and transcript highlighting preserve exact phrase text', () => {
  const transcript = "Since then, I've made friends. I also think it's quieter than downtown.";
  const phrases = ["Since then, I've", "It's quieter than", 'My goal is to'];
  assert.deepEqual(phrasesUsed(transcript, phrases), ["Since then, I've", "It's quieter than"]);
  assert.deepEqual(splitHighlightedText(transcript, phrases), [
    { text: "Since then, I've", highlighted: true },
    { text: ' made friends. I also think ', highlighted: false },
    { text: "it's quieter than", highlighted: true },
    { text: ' downtown.', highlighted: false },
  ]);
});

test('notes must match every cue point label and are length-limited', () => {
  const labels = ['Before', 'The change'];
  assert.deepEqual(validSupportNotes([
    { label: 'Before', note: 'old routine' },
    { label: 'The change', note: 'new city'.repeat(100) },
  ], labels), [
    { label: 'Before', note: 'old routine' },
    { label: 'The change', note: 'new city'.repeat(75) },
  ]);
  assert.equal(validSupportNotes([{ label: 'wrong', note: 'x' }, { label: 'The change', note: '' }], labels), null);
  assert.equal(validSupportNotes([], labels), null);
});

test('focus-question and phrase-noticing answer routes are removed', () => {
  assert.equal(existsSync(new URL('../../src/app/api/week/speaking/focus/route.ts', import.meta.url)), false);
  assert.equal(existsSync(new URL('../../src/app/api/week/speaking/notice/route.ts', import.meta.url)), false);
  const projection = read('lib/curriculum/week-speaking-support.ts');
  assert.match(projection, /model: unlocked \? \{ text:/);
  assert.match(projection, /usefulPhrases: unlocked \? config\.noticePhrases : \[\]/);
  assert.doesNotMatch(projection, /focus_choice|focus_correct|notice_selected/);
  const returnedState = projection.slice(projection.indexOf('  return {'), projection.indexOf('\n  };', projection.indexOf('  return {')));
  assert.doesNotMatch(returnedState, /answerIndex|focusQuestion|distractors/);
});

test('the model and useful phrases stay server-gated until the kept first recording is checked', () => {
  const projection = read('lib/curriculum/week-speaking-support.ts');
  assert.match(projection, /const unlocked = Boolean\(flow\?\.model_unlocked && attempt\?\.first_recording_path && attempt\.first_transcript\)/);
  assert.match(projection, /model: unlocked \? \{ text: staticWeek\.speaking\.model, audioUrl: modelAudioUrl, parts: config\.modelParts \} : null/);
  assert.match(projection, /usefulPhrases: unlocked \? config\.noticePhrases : \[\]/);
  const page = read('src/app/week/[n]/[task]/page.tsx');
  assert.match(page, /loadWeekSpeakingSupport\(number\)/);
});

test('the model script is hidden until asked for, with labelled parts and comparisons', () => {
  const component = read('components/b1b2/WeekSpeakingSupport.tsx');
  assert.match(component, /const \[scriptShown, setScriptShown\] = useState\(false\)/);
  assert.match(component, /Show the script/);
  assert.match(component, /aria-expanded=\{scriptShown\}/);
  assert.match(component, /<SpeakingModelPlayer audioUrl=\{model\.audioUrl\}/);
  assert.match(component, /part\.cuePoints\.join/);
  assert.match(component, /part\.purpose/);
  assert.match(component, /<Transcript text=\{part\.text\} phrases=\{usefulPhrases\}/);
  assert.match(component, /phrasesUsed\(take\.transcript, phrases\)/);
  assert.match(component, /What you talked about/);
  assert.doesNotMatch(component, /focusQuestion|markFocusAnswer|saveNotice|noticeSelected|Check and continue|tap the phrases you hear/);
});

test('retry copy gives try 2 fixes and a check count, and empty Useful sentences to keep choices stay hidden', () => {
  const component = read('components/b1b2/WeekSpeakingSupport.tsx');
  const retryStep = component.slice(component.indexOf("key: 'try2'"), component.indexOf('if (speakingParts)'));
  // Copy reflects the actual number of available fixes, including none.
  assert.match(retryStep, /latestChecked\?\.feedback\?\.tryTwoFixes\?\.length/);
  assert.match(retryStep, /Try the fix above/);
  assert.match(retryStep, /Try the two fixes above/);
  assert.match(retryStep, /Try the three fixes above/);
  assert.match(retryStep, /checksRemainingMessage\(checksRemaining\)/);
  assert.doesNotMatch(retryStep, /up to three tries|up to two phrases|Choose up to two phrases/);
  assert.match(component, /Your first recording counts for Week \{week\}\./);
  assert.doesNotMatch(component, /Your kept first recording counts/);
  assert.match(retryStep, /takeWithYouChoices\.length > 0 &&/);
  assert.match(retryStep, /chosen\.length > 0 &&/);
  assert.doesNotMatch(retryStep, /Choose up to two phrases to keep on screen/);
});

test('system explanations are removed from learner speaking view and transcript is folded', () => {
  const component = read('components/b1b2/WeekSpeakingSupport.tsx');
  const detailsView = read('components/b1b2/SpeakingFeedbackDetails.tsx');
  assert.match(component, /checksRemainingMessage\(checksRemaining\)/);
  assert.doesNotMatch(component, /Scores for older recordings used a different method/);
  assert.doesNotMatch(component, /There are five checks in total/);
  assert.doesNotMatch(component, /of 5 weekly checks used/);
  assert.doesNotMatch(detailsView, /We do not know how you pronounced them/);
  assert.doesNotMatch(detailsView, /Build a better sentence/);
  assert.match(detailsView, /<details[\s\S]*?<summary[^>]*>\s*Your transcript\s*<\/summary>/);
});

test('the labelled "Record try N" retry button is shown on a phone, with no phone-only copy', () => {
  const component = read('components/b1b2/WeekSpeakingSupport.tsx');
  const lab = read('components/labs/SpeakingLab.tsx');
  // The retry control used to be desktop-only, swapped below 640 px for a
  // fixed bar labelled "Record again", so a phone had no button called
  // "Record try 2" at all. One labelled button now serves every screen.
  assert.doesNotMatch(component, /className="hidden sm:block"/);
  assert.doesNotMatch(component, /aria-label="Speaking recording controls"/);
  // Retry buttons are labelled with the saved try number, not a generic "Record again".
  assert.match(component, /const nextTryNumber = props\.first \? props\.retryCount \+ 2 : 1/);
  assert.equal((component.match(/label=\{`Record try \$\{nextTryNumber\}`\}/g) ?? []).length, 2, 'both retry states use the labelled button');
  assert.match(component, /label="Record try 1"/);
  assert.equal((component.match(/<RecordButton/g) ?? []).length, 4, 'the first recording, both retry branches, and Record again beside an unsaved recording');
  // Checks-left is shown on both the first-recording and retry steps.
  assert.equal((component.match(/checksRemainingMessage\(checksRemaining\)/g) ?? []).length, 4);
  const retryStep = component.slice(component.indexOf("key: 'try2'"), component.indexOf('if (speakingParts)'));
  assert.ok(retryStep.indexOf('<RecordButton') >= 0);
  assert.ok(retryStep.indexOf('<RecordButton') < retryStep.indexOf('Choose a useful sentence to keep'),
    'the retry action stays above optional phrase controls on a phone');
  // The lab's Record and Stop buttons are in the page on every screen. Its old
  // fixed phone bar would cover the task bar's Back and Next.
  assert.match(lab, /\(!feedback \|\| isRecording \|\| isAnalyzing \|\| isStarting\) && \(\s*<div className="flex flex-wrap/);
  assert.match(lab, /<div className="pt-1">\s*<button[\s\S]*?Record again/);
  assert.doesNotMatch(lab, /fixed inset-x-0 bottom-0|max-sm:hidden|hidden pt-1 sm:block/);
});

test('the speaking model uses the shared audio transport controls, including stop', () => {
  const player = read('components/b1b2/SpeakingModelPlayer.tsx');
  const controls = read('components/b1b2/AudioTransportControls.tsx');
  const listening = read('components/b1b2/ListeningTrialPlayer.tsx');
  assert.match(player, /<AudioTransportControls/);
  assert.match(listening, /<AudioTransportControls/);
  for (const marker of ['⟲ {SKIP_SECONDS} s', '{SKIP_SECONDS} s ⟳', 'Stop', 'PLAYBACK_RATES', 'type="range"', "event.key === ' '", 'ArrowLeft', 'ArrowRight']) {
    assert.ok(controls.includes(marker), `shared controls include ${marker}`);
  }
});

test('migration and Delete my data history are retained without clearing old attempts', () => {
  const migration = read('supabase-b1-b2/migrations/0060_week_speaking_support.sql');
  for (const column of ['notes', 'focus_choice', 'focus_correct', 'notice_selected', 'first_recording_path', 'second_recording_path']) {
    assert.match(migration, new RegExp(`\\b${column}\\b`));
  }
  assert.match(migration, /delete from public\.week_speaking_attempts/);
  assert.match(migration, /delete_my_learning_data\(\)/);
});

test('the checks left are for the week, and the message says so', () => {
  assert.equal(checksRemainingMessage(3), 'You can get feedback 3 more times this week.');
  assert.equal(checksRemainingMessage(2), 'You can get feedback 2 more times this week.');
  assert.equal(checksRemainingMessage(1), 'You can get feedback 1 more time this week.');
  for (const none of [5, 4, 0, -1, undefined]) assert.equal(checksRemainingMessage(none), null);
});
