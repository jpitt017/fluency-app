import { normalizeErrorPage } from '@/lib/observability/error-labels.mjs';

type ErrorKind = 'client_error' | 'server_error' | 'save_failure' | 'ai_failure';
type ErrorAction = 'page-error' | 'unhandled-rejection' | 'api-response' | 'api-save' | 'ai-route' | 'server-request';

const SEND_PATH = '/api/monitor/errors';
const recent = new Map<string, number>();
let supabaseOrigin: string | null = null;
try {
  supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : null;
} catch {
  supabaseOrigin = null;
}

function send(eventKind: ErrorKind, action: ErrorAction) {
  const page = normalizeErrorPage(window.location.pathname);
  const key = `${page}:${action}:${eventKind}`;
  const now = Date.now();
  if (now - (recent.get(key) ?? 0) < 1000) return;
  recent.set(key, now);
  if (recent.size > 40) recent.clear();
  // Only fixed labels leave the browser. No error text, response body, URL
  // query, stack, learner text, credentials or recording data is inspected.
  void window.fetch(SEND_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ page, action, eventKind }),
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => undefined);
}

function requestPath(input: RequestInfo | URL): string | null {
  try {
    const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    const url = new URL(raw, window.location.href);
    if (url.origin === window.location.origin && url.pathname !== SEND_PATH && url.pathname.startsWith('/api/')) return url.pathname;
    // Browser Supabase writes (including private recording object operations)
    // are represented by one fixed synthetic label; never persist the database
    // path, table name, storage key, query, or recording identifier.
    if (supabaseOrigin && url.origin === supabaseOrigin
        && (url.pathname.startsWith('/rest/v1/') || url.pathname.startsWith('/storage/v1/object/'))) {
      return '/api/_supabase';
    }
    return null;
  } catch {
    return null;
  }
}

function isAiPath(path: string) {
  return /^\/api\/(?:writing\/correct|speaking\/|week\/sentence|mediation\/feedback|review\/check-rewrite)/.test(path);
}

function isSaveFailure(response: Response, method: string, path: string) {
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !isAiPath(path) && response.status >= 400) return true;
  return false;
}

const originalFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const path = requestPath(input);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  try {
    const response = await originalFetch(input, init);
    if (!path) return response;
    if (response.status >= 500) {
      if (isAiPath(path)) send('ai_failure', 'ai-route');
      else {
        send('server_error', 'api-response');
        if (method !== 'GET' && method !== 'HEAD') send('save_failure', 'api-save');
      }
    } else if (isSaveFailure(response, method, path)) {
      send('save_failure', 'api-save');
    } else if (response.ok && method !== 'GET' && method !== 'HEAD' && !isAiPath(path)) {
      // Many save routes return HTTP 200 with an explicit false outcome.
      // Read booleans only; never forward any response fields or text.
      const payload = await response.clone().json().catch(() => null) as Record<string, unknown> | null;
      if (payload && (payload.saved === false || payload.success === false || payload.stored === false || payload.ok === false)) {
        send('save_failure', 'api-save');
      }
    }
    return response;
  } catch (error) {
    if (path) send(isAiPath(path) ? 'ai_failure' : method !== 'GET' && method !== 'HEAD' ? 'save_failure' : 'client_error',
      isAiPath(path) ? 'ai-route' : method !== 'GET' && method !== 'HEAD' ? 'api-save' : 'api-response');
    throw error;
  }
};

window.addEventListener('error', () => send('client_error', 'page-error'));
window.addEventListener('unhandledrejection', () => send('client_error', 'unhandled-rejection'));
