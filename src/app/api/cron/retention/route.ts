import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendIssueAlert } from '@/lib/issues/email';
import { issueEmailRetryFrom } from '@/lib/issues/types.mjs';
import { recordOperationalError } from '@/lib/observability/server';
import { recordingRetentionMode } from '@/lib/b1b2/recording-retention.mjs';
import {
  PRACTICE_DELETE_LIMIT,
  WEEKLY_DELETE_LIMIT,
  clearExpiredFiles,
  removeListedFiles,
} from '@/lib/b1b2/recording-cleanup.mjs';

export const maxDuration = 60;
/** Stop starting new batches after this, so the run can still report. */
const PRACTICE_TIME_MS = 20_000;
const TOTAL_TIME_MS = 45_000;

type Cleared = { found: number; deleted: number; failed: number; waiting: number; finished: boolean; missing?: boolean };

async function reportStepFailure(step: string, error: unknown) {
  // The message is our own text with a database code: no path, ID or name.
  console.error(`[retention] ${step} failed:`, error instanceof Error ? error.message : 'unknown error');
  await recordOperationalError({ page: '/other', action: 'server-request', eventKind: 'server_error' });
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: 'Supabase service credentials are not configured.' }, { status: 503 });
  }

  const startedAt = Date.now();
  const admin = createClient(supabaseUrl, serviceKey);
  const { data, error } = await admin.rpc('cleanup_expired_retention_data');
  if (error) {
    await recordOperationalError({ page: '/other', action: 'server-request', eventKind: 'server_error' });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  // 0102 is additive: during a rolling deployment the new app can still run
  // against the old schema, where this separate cleanup RPC is not installed.
  const errorCleanup = await admin.rpc('cleanup_app_error_daily');
  const monitoringCleanupMissing = ['42883', 'PGRST202'].includes(errorCleanup.error?.code ?? '');
  if (errorCleanup.error && !monitoringCleanupMissing) {
    await recordOperationalError({ page: '/other', action: 'server-request', eventKind: 'server_error' });
    console.error('[monitoring] Error-log retention cleanup failed');
    return NextResponse.json({ error: 'Retention cleanup failed.' }, { status: 500 });
  }

  const payload = (data ?? {}) as {
    cache_deleted?: number;
    logs_deleted?: number;
    usage_deleted?: number;
    expired_audio_paths?: string[];
  };

  const audioPaths = Array.isArray(payload.expired_audio_paths)
    ? payload.expired_audio_paths.filter((p): p is string => typeof p === 'string' && p.length > 0)
    : [];

  // Practice and Part 3: deleted after 12 months in every mode, as before.
  let practice: Cleared | null = null;
  try {
    practice = await clearExpiredFiles(admin, {
      list: 'list_expired_practice_files', remove: true, limit: PRACTICE_DELETE_LIMIT, deadline: startedAt + PRACTICE_TIME_MS,
    });
    // Before 0110 the clean-up itself names the files, and names them only once.
    if (practice.missing) practice = await removeListedFiles(admin, audioPaths);
    if (practice.failed > 0) await reportStepFailure('Practice recordings', new Error(`${practice.failed} files not deleted`));
  } catch (cause) {
    await reportStepFailure('Practice recordings', cause);
  }

  // Retry alerts that were not delivered; Resend deduplicates by issue id.
  // "Broken" reports are tried until they go out. The other types are tried for a
  // few days only, so reports from before these emails never arrive all at once.
  const waiting = await Promise.all([
    admin.from('issue_reports').select('id').eq('type', 'broken').is('email_sent_at', null).order('created_at').limit(5),
    admin.from('issue_reports').select('id').neq('type', 'broken').is('email_sent_at', null).gte('created_at', issueEmailRetryFrom(startedAt)).order('created_at').limit(5),
  ]);
  for (const pending of waiting) {
    if (pending.error) console.error('[issues] Could not load pending alerts:', pending.error.message);
    for (const issue of pending.data ?? []) await sendIssueAlert(admin, issue.id);
  }

  // Weekly lessons, last: a problem here never stops the work above.
  const mode = recordingRetentionMode();
  let weekly: Cleared | null = null;
  if (mode !== 'off') {
    try {
      weekly = await clearExpiredFiles(admin, {
        list: 'list_expired_week_speaking_files', remove: mode === 'delete', limit: WEEKLY_DELETE_LIMIT, deadline: startedAt + TOTAL_TIME_MS,
      });
      if (weekly.failed > 0) await reportStepFailure('Weekly recordings', new Error(`${weekly.failed} files not deleted`));
    } catch (cause) {
      await reportStepFailure('Weekly recordings', cause);
    }
  }
  const recordings = {
    mode,
    practice: practice ?? 'failed',
    weekly: mode === 'off' ? 'off' : weekly?.missing ? 'skipped: migration 0110 is not live' : weekly ?? 'failed',
  };
  console.log('[retention]', JSON.stringify(recordings));

  return NextResponse.json({
    ok: true,
    cacheDeleted: payload.cache_deleted ?? 0,
    logsDeleted: payload.logs_deleted ?? 0,
    usageDeleted: payload.usage_deleted ?? 0,
    storageFilesRemoved: practice?.deleted ?? 0,
    recordings,
    errorMonitoringRowsDeleted: typeof errorCleanup.data === 'number' ? errorCleanup.data : 0,
  });
}
