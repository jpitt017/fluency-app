import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recordedSeconds, talkLength, talkLengthHint, talkPartLabel, talkTarget } from '../../lib/b1b2/talk-length.mjs';

test('the weekly talk timer shows whole seconds and the target', () => {
  assert.deepEqual([0, 999, 1000, 61_900].map((ms) => recordedSeconds(ms).label), ['0 seconds', '0 seconds', '1 second', '61 seconds']);
  assert.equal(recordedSeconds(-5).seconds, 0);
});

const STOP = 'You can stop when you are ready.';
const FINISH = 'Finish your talk now.';
const hints = (week, seconds) => seconds.map((second) => talkLengthHint(second, week));

test('Weeks 1–5 keep the 60–90 second talk and the same timer messages', () => {
  for (const week of [1, 2, 3, 4, 5, null, undefined]) {
    assert.equal(talkLength(week).text, '60–90 seconds', `week ${week}`);
    assert.equal(talkTarget(week), 'Target: 60–90 seconds', `week ${week}`);
    assert.deepEqual(hints(week, [0, 59, 60, 90, 91]), ['', '', STOP, STOP, FINISH], `week ${week}`);
  }
});

test('the talk is 90 seconds in Week 6 and 2 minutes from Week 7', () => {
  assert.equal(talkTarget(6), 'Target: 90 seconds');
  assert.deepEqual(hints(6, [80, 89, 90, 105, 106]), ['', '', STOP, STOP, FINISH]);
  for (let week = 7; week <= 32; week++) {
    assert.equal(talkLength(week).text, '2 minutes', `week ${week}`);
    assert.equal(talkTarget(week), 'Target: 2 minutes (120 seconds)', `week ${week}`);
    assert.deepEqual(hints(week, [90, 119, 120, 135, 136]), ['', '', STOP, STOP, FINISH], `week ${week}`);
  }
});

test('every button that records the weekly talk has the timer, and other recordings do not', () => {
  const week = readFileSync('components/b1b2/WeekSpeakingSupport.tsx', 'utf8');
  const buttons = week.match(/<RecordButton[\s\S]*?\/>/g);
  assert.equal(buttons.length, 4);
  for (const button of buttons) assert.match(button, /\n\s+talkWeek=\{week\}\n/, button);
  const details = readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8');
  assert.match(details, /\{talkWeek && recording && <TalkTimer week=\{talkWeek\} \/>\}/);
  for (const button of details.match(/<RecordButton[\s\S]*?\/>/g)) assert.doesNotMatch(button, /\btalkWeek\b/);
  // Part 1 and Part 4 have other lengths.
  assert.match(readFileSync('components/labs/SpeakingLab.tsx', 'utf8'), /\{isRecording && showPlanCard && <TalkTimer week=\{talkWeek\} \/>\}/);
});

test('the AI label: Weeks 1–5 keep it, and later weeks say that a shorter talk is fine', () => {
  for (const week of [1, 2, 3, 4, 5, null]) assert.equal(talkPartLabel(week), 'Part 2: Long turn (60–90 seconds)', `week ${week}`);
  for (const [week, length] of [[6, '90 seconds'], [7, '2 minutes'], [32, '2 minutes']]) {
    const label = talkPartLabel(week);
    assert.ok(label.startsWith(`Part 2: Long turn (target: about ${length}.`), label);
    assert.match(label, /a shorter talk is not a mistake and must not lower any score/);
    assert.match(label, /give one friendly tip/);
    // "follow-up" in a label switches on the rules for Part 4.
    assert.doesNotMatch(label, /follow-up/i);
  }
  assert.match(readFileSync('src/app/api/week/speaking/check/route.ts', 'utf8'), /partLabel: talkPartLabel\(info\.week\)/);
  assert.match(readFileSync('src/app/api/speaking/evaluate/route.ts', 'utf8'), /partType === 'long_turn' \? talkPartLabel\(effectiveWeek\)/);
});

test('the syllabus gives the same talk lengths for Weeks 1–8', () => {
  const { skillLadders } = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/two-stage-syllabus.json', 'utf8'));
  const levels = Object.fromEntries(skillLadders.find(({ key }) => key === 'speakingTask').levels.map(({ weeks, value }) => [weeks, value]));
  assert.equal(levels['1-4'], '60-90 s');
  assert.equal(levels['5-8'], '60-90 s (Week 5), 90 s (Week 6), 2 min (Weeks 7-8)');
});
