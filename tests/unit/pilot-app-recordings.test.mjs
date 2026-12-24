import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clickLeavesPage, KEPT_RECORDING_FAILED, KEPT_RECORDING_OFFLINE, KEPT_RECORDING_SIGNED_OUT, keptRecordingMessage,
} from '../../lib/b1b2/kept-recording.mjs';
import { findSavedRecording, recordingSaveKey, SAVE_KEY_METADATA } from '../../lib/b1b2/saved-recording.mjs';
import { clearPlanNotes, openingPlanNotes, PLAN_NOTES_PREFIX, readPlanNotes, writePlanNotes } from '../../lib/b1b2/speaking-plan-notes.mjs';
import { setPageDeletionGeneration } from '../../lib/b1b2/deletion-epoch.mjs';
import { clearLearnerBrowserState, LEARNER_STORAGE_PREFIXES } from '../../lib/b1b2/data-deleted-elsewhere.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('why a recording was not saved, without ever asking for a refresh', () => {
  assert.equal(keptRecordingMessage(null), KEPT_RECORDING_OFFLINE);
  assert.equal(keptRecordingMessage(401, 'Sign in to save your recording.'), KEPT_RECORDING_SIGNED_OUT);
  assert.equal(keptRecordingMessage(503, 'Your recording may have been saved. Refresh the page to check.'), KEPT_RECORDING_FAILED);
  assert.equal(keptRecordingMessage(500), KEPT_RECORDING_FAILED);
  assert.equal(keptRecordingMessage(400, 'Choose a recording under 10 MB.'), 'Choose a recording under 10 MB.');
});

test('only a click that opens another page in this tab asks first', () => {
  const here = 'https://app.test/week/1/speaking';
  const click = (link, extra = {}) => clickLeavesPage({
    button: 0, target: { closest: () => link && { target: '', hasAttribute: () => false, ...link } }, ...extra,
  }, here);
  assert.equal(click({ href: 'https://app.test/dashboard' }), true);
  assert.equal(click({ href: 'https://other.test/' }), true);
  assert.equal(click(null), false);
  assert.equal(click({ href: `${here}#record` }), false);
  assert.equal(click({ href: 'https://app.test/login', target: '_blank' }), false);
  assert.equal(click({ href: 'blob:https://app.test/1' }), false);
  assert.equal(click({ href: 'https://app.test/dashboard' }, { ctrlKey: true }), false);
});

test('an unsaved recording is never put in browser storage', () => {
  for (const file of ['components/b1b2/useKeptRecording.ts', 'components/b1b2/useLocalRecordingUrl.ts', 'components/b1b2/useSelfRecording.ts', 'components/b1b2/KeptRecordingPanel.tsx', 'lib/b1b2/kept-recording.mjs']) {
    assert.doesNotMatch(read(file), /localStorage|sessionStorage|indexedDB|caches\./, file);
  }
  assert.doesNotMatch(read('src/app/offline/page.tsx'), /Your answers are saved/);
  assert.match(read('src/app/offline/page.tsx').replace(/\s+/g, ' '), /Recordings are not saved in this browser\./);
});

test('a saved recording is found by its own key only', async () => {
  const key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const files = { one: {}, two: { [SAVE_KEY_METADATA]: key } };
  const admin = { storage: { from: () => ({ info: async (path) => {
    if (path === 'broken') throw new Error('storage offline');
    return { data: { metadata: files[path] }, error: null };
  } }) } };
  const rows = ['broken', 'one', 'two'].map((recording_path) => ({ recording_path }));
  assert.equal((await findSavedRecording(admin, rows, key)).recording_path, 'two');
  assert.equal(await findSavedRecording(admin, rows.slice(0, 2), key), null);
  assert.equal(await findSavedRecording(admin, null, key), null);
  assert.equal(recordingSaveKey('not a key'), null);
});

class FakeStorage {
  items = new Map();
  get length() { return this.items.size; }
  key(index) { return [...this.items.keys()][index] ?? null; }
  getItem(key) { return this.items.get(key) ?? null; }
  setItem(key, value) { this.items.set(key, value); }
  removeItem(key) { this.items.delete(key); }
}

test('plan notes come back after a refresh, and only to the learner who wrote them', () => {
  const storage = new FakeStorage();
  const get = () => storage;
  const labels = ['The change', 'Now'];
  const first = '11111111-1111-4111-8111-111111111111';
  setPageDeletionGeneration(first);
  writePlanNotes(1, { 'The change': 'new city', Old: 'x' }, get);
  assert.deepEqual(readPlanNotes(1, labels, get), { 'The change': 'new city' });
  assert.equal(readPlanNotes(2, labels, get), null);

  // After a deletion, or for another learner, the generation is different.
  setPageDeletionGeneration('22222222-2222-4222-8222-222222222222');
  assert.equal(readPlanNotes(1, labels, get), null);
  setPageDeletionGeneration(null);
  assert.equal(readPlanNotes(1, labels, get), null, 'a signed-out page never shows a learner’s notes');

  setPageDeletionGeneration(first);
  clearPlanNotes(1, get);
  assert.equal(readPlanNotes(1, labels, get), null);
  assert.doesNotThrow(() => writePlanNotes(1, {}, () => { throw new Error('blocked'); }));
});

test('"Delete my learning data" removes the plan notes', () => {
  const storage = new FakeStorage();
  writePlanNotes(3, { Now: 'work' }, () => storage);
  assert.ok(LEARNER_STORAGE_PREFIXES.includes(PLAN_NOTES_PREFIX));
  clearLearnerBrowserState({ storages: [storage], doc: null });
  assert.equal(storage.length, 0);
});

test('Back asks before the router moves on: the guard listens from the root layout', () => {
  const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const layout = source('src/app/layout.tsx');
  assert.ok(layout.indexOf('<BackButtonGuard />') > 0 && layout.indexOf('<BackButtonGuard />') < layout.indexOf('{children}'));
  assert.match(source('components/b1b2/BackButtonGuard.tsx'), /useLayoutEffect\(/);
  assert.match(source('components/b1b2/useLeaveWarning.ts'), /setBackButtonGuard\(onPopState\)/);
});

test('8: words typed before the page is ready win over the saved notes, and the saved notes over the server', () => {
  const shown = { Now: 'server', 'The change': 'server', Reason: 'server' };
  assert.deepEqual(
    openingPlanNotes({ shown, stored: { Now: 'device', 'The change': 'device' }, typedEarly: { 'The change': 'typed' } }),
    { Now: 'device', 'The change': 'typed', Reason: 'server' },
  );
  // An emptied box is also the newest thing the learner did.
  assert.deepEqual(openingPlanNotes({ shown, stored: null, typedEarly: { Now: '' } }), { ...shown, Now: '' });
});
