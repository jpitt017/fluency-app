import type { Instrumentation } from 'next';
import { normalizeErrorPage } from '@/lib/observability/error-labels.mjs';

export const onRequestError: Instrumentation.onRequestError = async (_error, request) => {
  // Use the deployment's configured host, not an arbitrary inbound Host header.
  // In local development only, allow loopback. If no trusted origin is known,
  // the browser-side monitor still records the resulting 500 response.
  const deployedHost = process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const origin = deployedHost
    ? `https://${deployedHost}`
    : process.env.NODE_ENV !== 'production' && process.env.PORT
      ? `http://127.0.0.1:${process.env.PORT}`
      : null;
  if (!origin) return;

  let path = '/';
  try { path = new URL(request.path, 'http://instrumentation.invalid').pathname; } catch { /* fixed fallback */ }
  const page = normalizeErrorPage(path);
  try {
    await fetch(new URL('/api/monitor/errors', origin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ page, action: 'server-request', eventKind: 'server_error' }),
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // Observability must not fail or recursively report the original request.
  }
};
