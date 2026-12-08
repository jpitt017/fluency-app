import 'server-only';
import { headers } from 'next/headers';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { normalizeErrorPage } from '@/lib/observability/error-labels.mjs';

type EventKind = 'client_error' | 'server_error' | 'save_failure' | 'ai_failure';
type EventAction = 'page-error' | 'unhandled-rejection' | 'api-response' | 'api-save' | 'ai-route' | 'server-request';

export async function currentErrorPage(fallbackPath = '/') {
  try {
    const store = await headers();
    const referer = store.get('referer');
    return normalizeErrorPage(referer ? new URL(referer).pathname : fallbackPath);
  } catch {
    return normalizeErrorPage(fallbackPath);
  }
}

export async function recordOperationalError(args: {
  page: string;
  action: EventAction;
  eventKind: EventKind;
}) {
  const admin = createAdminSupabase();
  if (!admin) return;
  try {
    await admin.rpc('record_app_error', {
      p_page: normalizeErrorPage(args.page),
      p_action: args.action,
      p_event_kind: args.eventKind,
    });
  } catch {
    // Never let a monitoring failure change the learner-facing operation.
  }
}
