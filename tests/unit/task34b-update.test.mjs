import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { UPDATE_READY_MESSAGE } from '../../lib/curriculum/learner-messages.mjs';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('a waiting service worker activates only on the reload message', async () => {
  const handlers = {}; let skipped = 0;
  const self = { addEventListener(type, fn) { handlers[type] = fn; }, skipWaiting() { skipped++; }, clients: { claim: async () => {} }, location: { origin: 'https://example.invalid' } };
  runInNewContext(read('public/sw.js'), { self, caches: { open: async () => ({ put: async () => {} }) }, fetch: async () => ({ ok: false }), URL });
  let install; handlers.install({ waitUntil(promise) { install = promise; } });
  await install;
  assert.equal(skipped, 0);
  handlers.message({ data: { type: 'OTHER' } });
  assert.equal(skipped, 0);
  handlers.message({ data: { type: 'SKIP_WAITING' } });
  assert.equal(skipped, 1);
});

test('the update notice is shared and reload waits for controller change', () => {
  const banner = read('components/b1b2/OfflineBanner.tsx');
  assert.equal(UPDATE_READY_MESSAGE, 'A new version is ready');
  assert.match(banner, /registration\?\.waiting/);
  assert.match(banner, /controllerchange/);
  assert.match(banner, /SECONDARY_ACTION_BUTTON_CLASS/);
  assert.match(banner, /postMessage\(\{ type: 'SKIP_WAITING' \}\)/);
});
