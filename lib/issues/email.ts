import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ISSUE_EMAIL_GROUP_MINUTES, ISSUE_TYPE_LABELS } from './types.mjs';

/**
 * Email the owner about a new report of any type. Only the type, the page and a
 * link are sent: never the report's words or who wrote it.
 *
 * It never throws: a report is already saved, so an email problem must not turn
 * into an error for the learner. The daily job tries again.
 */
export async function sendIssueAlert(admin: SupabaseClient, id: string): Promise<boolean> {
  try {
    const { data: report, error } = await admin.from('issue_reports')
      .select('type,page_url,email_sent_at').eq('id', id).maybeSingle();
    if (error || !report) {
      console.error('[issues] Could not load alert metadata:', error?.message ?? 'report missing');
      return false;
    }
    const label = (ISSUE_TYPE_LABELS as Record<string, string>)[report.type];
    if (!label) { console.error('[issues] Unknown report type; no email sent.'); return false; }

    let path = '(unknown page)';
    try { path = new URL(report.page_url).pathname || '/'; } catch {
      // Card and feedback reports save a path such as "/review".
      if (/^\/[a-z0-9/_-]*$/i.test(report.page_url ?? '')) path = report.page_url;
    }
    // Never allow header or body line injection. Query strings and fragments are excluded.
    path = path.replace(/[\r\n]/g, '').slice(0, 1024);
    const pageHash = createHash('sha256').update(path).digest('hex');
    // An address in the page's path is not ours to pass on.
    const page = path.split('/').map((part) => (/@|%40/i.test(part) ? '(hidden)' : part)).join('/');

    return report.type === 'broken'
      ? await sendBroken(admin, id, label, page, pageHash)
      : await sendOther(admin, id, report, label, page, pageHash);
  } catch (error) {
    console.error('[issues] Email alert failed:', error);
    return false;
  }
}

/** "Something is broken" keeps its database claim (0034), which takes only this type. */
async function sendBroken(admin: SupabaseClient, id: string, label: string, page: string, pageHash: string) {
  const token = randomUUID();
  const { data: claim, error: claimError } = await admin.rpc('claim_issue_alert', { p_id: id, p_page_hash: pageHash, p_token: token });
  if (claimError) { console.error('[issues] Could not claim alert:', claimError.message); return false; }
  if (claim === 'grouped' || claim === 'done') return true;
  if (claim !== 'send') return false;
  const sent = await deliver(id, label, page);
  const { data, error } = await admin.rpc('finish_issue_alert', { p_id: id, p_page_hash: pageHash, p_token: token, p_sent: sent });
  if (error || !data) { console.error('[issues] Could not finish alert claim:', error?.message ?? 'claim lost'); return false; }
  return sent;
}

/**
 * The other types use the same columns without a claim. Two reports at the same
 * moment may send two emails; none is lost, because a report is marked only
 * after its email is accepted.
 */
async function sendOther(
  admin: SupabaseClient, id: string, report: { type: string; email_sent_at: string | null },
  label: string, page: string, pageHash: string,
) {
  if (report.email_sent_at) return true;
  const since = new Date(Date.now() - ISSUE_EMAIL_GROUP_MINUTES * 60_000).toISOString();
  const { data: recent, error: recentError } = await admin.from('issue_reports').select('id')
    .eq('type', report.type).eq('email_page_hash', pageHash).eq('email_grouped', false).gte('email_sent_at', since).limit(1);
  if (recentError) { console.error('[issues] Could not check recent alerts:', recentError.message); return false; }
  const grouped = Boolean(recent?.length);
  if (!grouped && !(await deliver(id, label, page))) return false;
  const { error } = await admin.from('issue_reports')
    .update({ email_sent_at: new Date().toISOString(), email_grouped: grouped, email_page_hash: pageHash })
    .eq('id', id).is('email_sent_at', null);
  if (error) { console.error('[issues] Could not mark alert as sent:', error.message); return false; }
  return true;
}

async function deliver(id: string, label: string, page: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.ISSUE_EMAIL_FROM;
  const to = process.env.ISSUE_ADMIN_EMAIL;
  const base = process.env.ISSUE_APP_URL;
  if (!apiKey || !from || !to || !base) {
    console.error('[issues] Email settings are missing; alert remains pending.');
    return false;
  }
  try {
    const url = new URL('/teacher?tab=issues', base).toString();
    const response = await fetch('https://api.resend.com/emails', {
      signal: AbortSignal.timeout(5000), method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `issue/${id}` },
      body: JSON.stringify({ from, to: [to], subject: `[Fluency] ${label}: ${page}`, text: `Type: ${label}\nPage: ${page}\n\nView issues: ${url}` }),
    });
    if (!response.ok) console.error('[issues] Email delivery failed:', response.status);
    return response.ok;
  } catch (error) {
    console.error('[issues] Email delivery failed:', error);
    return false;
  }
}
