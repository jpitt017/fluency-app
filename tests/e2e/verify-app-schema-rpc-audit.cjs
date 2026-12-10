'use strict';

// Node preload used by the E2E web server. Record only verifier RPC paths so
// the browser regression can observe server-side Supabase calls without
// logging request headers, credentials, payloads, or responses.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node's --require preloads must remain CommonJS.
const fs = require('node:fs');
const originalFetch = globalThis.fetch;
const logFile = process.env.E2E_SCHEMA_RPC_LOG_FILE;

if (typeof originalFetch === 'function' && typeof logFile === 'string' && logFile) {
  globalThis.fetch = function auditedFetch(input, init) {
    const rawUrl = input instanceof URL
      ? input.href
      : input instanceof Request
        ? input.url
        : String(input);
    try {
      const parsed = new URL(rawUrl);
      if (parsed.pathname.toLowerCase().endsWith('/rest/v1/rpc/verify_app_schema')) {
        fs.appendFileSync(logFile, `${JSON.stringify({ pid: process.pid, pathname: parsed.pathname })}\n`, { mode: 0o600 });
      }
    } catch {
      // Let the original fetch report malformed URLs as it normally would.
    }
    return originalFetch.call(this, input, init);
  };
}
