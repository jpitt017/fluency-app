import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isErrorAction, isErrorKind, normalizeErrorPage } from '../../lib/observability/error-labels.mjs';

const client = readFileSync('src/instrumentation-client.ts', 'utf8');
const server = readFileSync('src/instrumentation.ts', 'utf8');
const ai = readFileSync('lib/b1b2/observability.ts', 'utf8');
const panel = readFileSync('components/b1b2/ErrorMonitoringPanel.tsx', 'utf8');
const teacher = readFileSync('src/app/teacher/page.tsx', 'utf8');

test('page paths are normalized to an allowlisted page, never retain query or dynamic content', () => {
  assert.equal(normalizeErrorPage('/week/4?answer=private'), '/week/[n]');
  assert.equal(normalizeErrorPage('/teacher?tab=errors'), '/teacher');
  assert.equal(normalizeErrorPage('/week/private-learner-text'), '/other');
  assert.equal(normalizeErrorPage('not a path'), '/other');
  assert.equal(isErrorAction('api-save'), true);
  assert.equal(isErrorAction('learner says hello'), false);
  assert.equal(isErrorKind('save_failure'), true);
  assert.equal(isErrorKind('provider secret'), false);
});

test('client monitor records runtime, rejected promise, server, AI and failed-save outcomes without error details', () => {
  assert.match(client, /addEventListener\('error'/);
  assert.match(client, /addEventListener\('unhandledrejection'/);
  assert.match(client, /response\.status >= 500/);
  assert.match(client, /send\('save_failure', 'api-save'\)/);
  assert.match(client, /payload\.saved === false/);
  assert.match(client, /payload\.ok === false/);
  assert.doesNotMatch(client, /error\.message|error\.stack|JSON\.stringify\(error\)/);
  assert.match(client, /url\.origin === window\.location\.origin/);
  assert.match(client, /url\.origin === supabaseOrigin/);
  assert.match(client, /url\.pathname !== SEND_PATH/);
  assert.match(client, /url\.pathname\.startsWith\('\/rest\/v1\/'\)/);
  assert.match(client, /return '\/api\/_supabase'/);
  assert.match(client, /keepalive: true/);
  assert.match(server, /onRequestError/);
  assert.match(server, /eventKind: 'server_error'/);
  assert.match(ai, /params\.statusCode >= 500/);
  assert.match(ai, /eventKind: 'ai_failure'/);
});

test('authorized teacher console shows daily totals and a failed-save badge', () => {
  assert.match(panel, /Failed saves/);
  assert.match(panel, /errors today \(UTC\)/);
  assert.match(panel, /failed saves today/);
  assert.match(panel, /last 90 days/);
  assert.match(teacher, /loadErrorMonitoringSummary\(\)/);
  assert.match(teacher, /failedSavesToday > 0/);
  assert.match(teacher, /tab=errors/);
  assert.ok(teacher.indexOf('if (!authorized)') < teacher.indexOf('loadErrorMonitoringSummary()'), 'only authenticated teachers reach the data query');
});
