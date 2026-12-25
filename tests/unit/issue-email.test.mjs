import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sendIssueAlert } from '../../lib/issues/email.ts';
import { ISSUE_TYPE_LABELS, issueEmailRetryFrom, issueEmailWaiting } from '../../lib/issues/types.mjs';

/** `recent`: an email about the same type and page went out in the last ten minutes. */
function fakeAdmin(report, { action = 'send', finishResult = true, recent = false, recentError = null, markError = null } = {}) {
  const calls = [];
  const updates = [];
  const recentFilters = [];
  return {
    calls, updates, recentFilters,
    from(table) {
      assert.equal(table, 'issue_reports');
      return {
        select(fields) {
          if (fields === 'id') {
            const query = {
              eq: (...filter) => { recentFilters.push(filter); return query; },
              gte: (...filter) => { recentFilters.push(filter); return query; },
              limit: async () => ({ data: recent ? [{ id: 'other' }] : [], error: recentError }),
            };
            return query;
          }
          // The report's words and its writer are never even read.
          assert.equal(fields, 'type,page_url,email_sent_at');
          const query = { eq: () => query, maybeSingle: async () => ({ data: report, error: null }) };
          return query;
        },
        update(values) {
          updates.push(values);
          return { eq: () => ({ is: async () => ({ error: markError }) }) };
        },
      };
    },
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: name === 'claim_issue_alert' ? action : finishResult, error: null };
    },
  };
}
const report = (type = 'broken', extra = {}) => ({
  type, page_url: 'https://example.com/labs?email=private@example.test#secret', email_sent_at: null,
  message: 'secret report', last_answer: 'secret writing', user_id: 'private-learner', ...extra,
});
const SETTINGS = { RESEND_API_KEY: 'test-key', ISSUE_EMAIL_FROM: 'sender@example.test', ISSUE_ADMIN_EMAIL: 'admin@example.test', ISSUE_APP_URL: 'https://example.com' };

/** Run with email settings and a fake Resend; returns the emails it was given. */
async function withResend(run, { reply = { ok: true }, settings = SETTINGS } = {}) {
  const saved = { ...process.env };
  const oldFetch = globalThis.fetch;
  const oldError = console.error;
  const sent = [];
  try {
    for (const key of Object.keys(SETTINGS)) delete process.env[key];
    Object.assign(process.env, settings);
    console.error = () => {};
    globalThis.fetch = async (_url, options) => { sent.push(JSON.parse(options.body)); return reply; };
    await run(sent);
  } finally { process.env = saved; globalThis.fetch = oldFetch; console.error = oldError; }
}

test('every type of report sends an email with only the type, the page and the link', async () => {
  assert.deepEqual(Object.keys(ISSUE_TYPE_LABELS), ['broken', 'unclear', 'feedback', 'idea']);
  for (const [type, label] of Object.entries(ISSUE_TYPE_LABELS)) {
    await withResend(async (sent) => {
      assert.equal(await sendIssueAlert(fakeAdmin(report(type)), 'issue-1'), true, type);
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0], {
        from: 'sender@example.test', to: ['admin@example.test'],
        subject: `[Fluency] ${label}: /labs`,
        text: `Type: ${label}\nPage: /labs\n\nView issues: https://example.com/teacher?tab=issues`,
      });
      assert.doesNotMatch(JSON.stringify(sent[0]), /private|secret|learner/);
    });
  }
});

test('saved paths are named, and an email address in a path is hidden', async () => {
  for (const [page_url, page] of [
    ['/review', '/review'],
    ['https://example.com/week/1', '/week/1'],
    ['https://example.com/x/private@example.test/y', '/x/(hidden)/y'],
    ['https://example.com/x/private%40example.test', '/x/(hidden)'],
    ['my private words', '(unknown page)'],
    [null, '(unknown page)'],
  ]) {
    await withResend(async (sent) => {
      await sendIssueAlert(fakeAdmin(report('feedback', { page_url })), 'id');
      assert.match(sent[0].text, new RegExp(`\nPage: ${page.replace(/[()]/g, '\\$&')}\n`));
      assert.doesNotMatch(JSON.stringify(sent[0]), /private/);
    });
  }
});

test('broken: the database claim still groups, and a failed send releases it', async () => {
  await withResend(async (sent) => {
    for (const [action, expected] of [['grouped', true], ['done', true], ['pending', false]]) {
      const admin = fakeAdmin(report(), { action });
      assert.equal(await sendIssueAlert(admin, 'id'), expected);
      assert.equal(admin.calls.length, 1);
    }
    assert.equal(sent.length, 0);
    assert.equal(await sendIssueAlert(fakeAdmin(report(), { finishResult: false }), 'id'), false);
  });
  await withResend(async (sent) => {
    const admin = fakeAdmin(report());
    assert.equal(await sendIssueAlert(admin, 'id'), false);
    assert.equal(sent.length, 1);
    assert.equal(admin.calls[1].name, 'finish_issue_alert');
    assert.equal(admin.calls[1].args.p_sent, false);
    assert.equal(admin.calls[0].args.p_page_hash.length, 64);
    assert.equal(admin.calls[0].args.p_token, admin.calls[1].args.p_token);
    assert.equal(admin.updates.length, 0);
  }, { reply: { ok: false, status: 500 } });
});

test('other types: no claim, one email in ten minutes for a type and page, and marked only when sent', async () => {
  await withResend(async (sent) => {
    const first = fakeAdmin(report('idea'));
    assert.equal(await sendIssueAlert(first, 'id'), true);
    assert.equal(first.calls.length, 0, 'the 0034 claim takes only "broken"');
    assert.equal(first.updates[0].email_grouped, false);
    assert.equal(first.updates[0].email_page_hash.length, 64);
    // Only these three columns: 0081 refuses any other change to a saved report.
    assert.deepEqual(Object.keys(first.updates[0]).sort(), ['email_grouped', 'email_page_hash', 'email_sent_at']);
    assert.deepEqual(first.recentFilters.map(([column]) => column), ['type', 'email_page_hash', 'email_grouped', 'email_sent_at']);
    assert.equal(first.recentFilters[0][1], 'idea');

    const grouped = fakeAdmin(report('idea'), { recent: true });
    assert.equal(await sendIssueAlert(grouped, 'id'), true);
    assert.equal(grouped.updates[0].email_grouped, true);
    assert.equal(await sendIssueAlert(fakeAdmin(report('idea', { email_sent_at: '2026-12-24T10:00:00Z' })), 'id'), true);
    assert.equal(await sendIssueAlert(fakeAdmin(report('idea'), { recentError: { message: 'offline' } }), 'id'), false);
    assert.equal(sent.length, 1);
    assert.equal(await sendIssueAlert(fakeAdmin(report('idea'), { markError: { message: 'offline' } }), 'id'), false);
  });
  await withResend(async () => {
    const failed = fakeAdmin(report('unclear'));
    assert.equal(await sendIssueAlert(failed, 'id'), false);
    assert.equal(failed.updates.length, 0, 'it stays waiting for the daily job');
  }, { reply: { ok: false, status: 500 } });
});

test('missing settings leave the report waiting, and a crash never reaches the learner', async () => {
  await withResend(async (sent) => {
    const broken = fakeAdmin(report());
    assert.equal(await sendIssueAlert(broken, 'id'), false);
    assert.equal(broken.calls[1].args.p_sent, false);
    const idea = fakeAdmin(report('idea'));
    assert.equal(await sendIssueAlert(idea, 'id'), false);
    assert.equal(idea.updates.length, 0);
    assert.equal(await sendIssueAlert({ from() { throw new Error('offline'); } }, 'id'), false);
    assert.equal(sent.length, 0);
  }, { settings: {} });
});

test('the daily job retries new reports of every type, but never an old pile of them', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(issueEmailRetryFrom(now), '2026-12-21T12:00:00.000Z');
  const issue = (type, created_at, email_sent_at = null) => ({ type, created_at, email_sent_at });
  assert.equal(issueEmailWaiting(issue('idea', '2026-12-23T12:00:00Z'), now), true);
  assert.equal(issueEmailWaiting(issue('idea', '2026-12-01T12:00:00Z'), now), false);
  assert.equal(issueEmailWaiting(issue('broken', '2026-12-01T12:00:00Z'), now), true);
  assert.equal(issueEmailWaiting(issue('broken', '2026-12-23T12:00:00Z', '2026-12-23T12:00:01Z'), now), false);
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  assert.match(read('src/app/api/cron/retention/route.ts'), /\.neq\('type', 'broken'\)\.is\('email_sent_at', null\)\.gte\('created_at', issueEmailRetryFrom\(startedAt\)\)/);
  // All three ways to send a report send the email, after the report is saved.
  for (const route of ['issues', 'review/report', 'feedback/report']) {
    const source = read(`src/app/api/${route}/route.ts`);
    assert.ok(source.indexOf(".from('issue_reports').insert(") < source.indexOf('await sendIssueAlert(admin,'), route);
    assert.doesNotMatch(source, /if \(type === 'broken'\)/);
  }
});
