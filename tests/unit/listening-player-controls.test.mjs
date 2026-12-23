import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const player = readFileSync(new URL('../../components/b1b2/ListeningTrialPlayer.tsx', import.meta.url), 'utf8');
const controls = readFileSync(new URL('../../components/b1b2/AudioTransportControls.tsx', import.meta.url), 'utf8');
const route = readFileSync(new URL('../../src/app/api/week/listening-play/route.ts', import.meta.url), 'utf8');

test('the shared transport has the listening and speaking controls', () => {
  assert.match(controls, /type="range"/, 'a draggable progress bar');
  assert.match(controls, /⟲ \{SKIP_SECONDS\} s/, 'back 5 s');
  assert.match(controls, /\{SKIP_SECONDS\} s ⟳/, 'forward 5 s');
  assert.match(controls, /Stop/, 'stop playback');
  assert.match(controls, /Pause/, 'play/pause');
  assert.match(controls, /formatClock\(value\)\} \/ \{formatClock\(duration\)/, 'elapsed / total time');
  assert.match(controls, /PLAYBACK_RATES = \[0\.8, 1\]/, 'two playback speeds (Task 49 · 7.13, 7.18)');
});

test('keyboard and screen-reader affordances are present in the shared player', () => {
  assert.match(controls, /event\.key === ' '/, 'space toggles playback');
  assert.match(controls, /ArrowLeft[\s\S]{0,160}ArrowRight/, 'arrows skip 5 s');
  assert.match(controls, /aria-pressed=\{playing\}/, 'play/pause exposes its state');
  assert.match(controls, /aria-valuetext=/, 'the seek bar reads as a time');
  assert.match(controls, /closest\('button, input, a, select, textarea'\)/, 'focused controls retain native key behavior');
  assert.match(player, /<AudioTransportControls/);
});

test('phones get large touch targets on every transport control', () => {
  const targets = [...controls.matchAll(/min-h-11 min-w-11/g)];
  assert.ok(targets.length >= 5, `expected every control to be at least 44px, found ${targets.length}`);
});

test('the listening trial has no play limit, only guidance', () => {
  assert.doesNotMatch(player, /listensLeft|both listens used|disabled=\{!playing/);
  assert.match(player, /Play it again as often as you need/);
});

test('Task 49 · 7.13: AI label, length before Play, speeds from the second listen, one guidance line', () => {
  const page = readFileSync(new URL('../../src/app/week/[n]/[task]/page.tsx', import.meta.url), 'utf8');
  assert.match(player, /\{AI_TRIAL_LABEL\}/);
  assert.match(player, /useState\(trial\.durationSeconds\)/, 'the length is known before the file loads');
  assert.match(player, /showSpeed = suggestedDone \|\| \(used > 0 && !playing && seconds === 0\)/);
  assert.equal(((player.match(/'Listen once for the main idea, then once more for the detail\.'/g) ?? []).length), 1);
  assert.doesNotMatch(page, /Listen once for the main idea/);
  assert.doesNotMatch(player, /Quick replay|real voices/);
  assert.equal((player.match(/<AudioTransportControls/g) ?? []).length, 1, 'one player only (7.62)');
});

test('a play report can never interrupt listening', () => {
  assert.match(route, /status: 204/);
  assert.match(route, /isReportablePlay/);
  assert.match(route, /console\.info\('\[listening_play\]'/);
  assert.doesNotMatch(route, /error\.message|String\(error\)/);
  assert.match(player, /keepalive: true/);
  assert.doesNotMatch(player, /if \(!response\.ok\)/);
});

test('the route needs no migration', () => {
  assert.doesNotMatch(route, /\.from\(|\.insert\(|\.upsert\(/);
});
