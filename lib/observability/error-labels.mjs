const PAGES = new Set(['/', '/dashboard', '/labs', '/review', '/teacher']);

export function normalizeErrorPage(pathname) {
  if (typeof pathname !== 'string') return '/other';
  const path = pathname.split(/[?#]/, 1)[0].replace(/\/$/, '') || '/';
  if (PAGES.has(path)) return path;
  // The hub and its task pages (/week/1/grammar) share one label.
  if (/^\/week\/\d+(?:\/[a-z]+)?$/.test(path)) return '/week/[n]';
  // Practice and its tool pages (/labs/writing) too.
  if (/^\/labs\/[a-z-]+$/.test(path)) return '/labs';
  return '/other';
}

export const ERROR_ACTIONS = Object.freeze([
  'page-error', 'unhandled-rejection', 'api-response', 'api-save', 'ai-route', 'server-request',
]);
export const ERROR_KINDS = Object.freeze([
  'client_error', 'server_error', 'save_failure', 'ai_failure',
]);

export function isErrorAction(value) {
  return typeof value === 'string' && ERROR_ACTIONS.includes(value);
}

export function isErrorKind(value) {
  return typeof value === 'string' && ERROR_KINDS.includes(value);
}
