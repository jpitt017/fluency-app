import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import test from 'node:test';

const migration = readFileSync('supabase-b1-b2/migrations/0071_restrict_verify_app_schema.sql', 'utf8');

function runtimeSources(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return runtimeSources(path);
    return /\.(?:js|jsx|mjs|ts|tsx)$/.test(extname(path)) ? [path] : [];
  });
}

test('0071 removes client execute privileges and grants only the Supabase service role', () => {
  assert.match(migration, /revoke all on function public\.verify_app_schema\(\) from public, anon, authenticated;/i);
  assert.match(migration, /grant execute on function public\.verify_app_schema\(\) to service_role;/i);
  assert.doesNotMatch(migration, /grant\s+execute\s+on\s+function\s+public\.verify_app_schema\(\)\s+to\s+(?:public|anon|authenticated)\b/i);
});

test('learner and teacher application code does not depend on verify_app_schema()', () => {
  const sources = ['src/app', 'components', 'lib'].flatMap(runtimeSources);
  assert.ok(sources.length > 0, 'runtime source directories are present');
  for (const path of sources) {
    assert.doesNotMatch(readFileSync(path, 'utf8'), /verify_app_schema/i, `${path} must not call the operational CI RPC`);
  }
});

test('fresh replay tests denial for client roles and a successful verifier call as service_role', () => {
  const replay = readFileSync('tests/database/verify-replay-schema.sql', 'utf8');
  assert.match(replay, /set role anon;[\s\S]*?perform public\.verify_app_schema\(\);[\s\S]*?insufficient_privilege/i);
  assert.match(replay, /set role authenticated;[\s\S]*?perform public\.verify_app_schema\(\);[\s\S]*?insufficient_privilege/i);
  assert.match(replay, /set role service_role;[\s\S]*?actual jsonb := public\.verify_app_schema\(\)/i);
  assert.match(replay, /aclexplode\(coalesce\(p\.proacl, acldefault\('f', p\.proowner\)\)\)/i,
    'fresh replay explicitly verifies the ACL contains no PUBLIC grant');
});

test('home and Week 1 E2E regression checks both routes signed out and signed in, including server RPCs', () => {
  const spec = readFileSync('tests/e2e/verify-app-schema-pages.spec.mjs', 'utf8');
  const audit = readFileSync('tests/e2e/helpers/verify-app-schema-rpc-audit.cjs', 'utf8');
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(spec, /visitWithoutVerifier\('\/'\)/);
  assert.match(spec, /visitWithoutVerifier\('\/week\/1'\)/);
  assert.match(spec, /acquireTestUser\(admin, 'verify-app-schema-pages'\)/,
    'the signed-in case borrows from the fixed E2E user pool');
  assert.match(spec, /page\.on\('request', inspectBrowserRequest\)/,
    'browser-side RPC calls are observed as well as server-side fetches');
  assert.match(audit, /\/rest\/v1\/rpc\/verify_app_schema/);
  assert.match(audit, /\{ pid: process\.pid, pathname: parsed\.pathname \}/,
    'the audit records only the RPC path and process id');
  assert.doesNotMatch(audit, /init\.(?:headers|body)|request\.(?:headers|body)/);
  assert.equal(
    (workflow.match(/E2E_SCHEMA_RPC_LOG_FILE: \$\{\{ runner\.temp \}\}\/verify-app-schema-rpc\.jsonl/g) ?? []).length,
    2,
    'the audit file is initialized and exported to the Playwright step so this regression cannot silently skip in CI',
  );
  assert.equal((workflow.match(/NODE_OPTIONS:.*verify-app-schema-rpc-audit\.cjs/g) ?? []).length, 1,
    'the audit preload runs in the Playwright step and its Next.js web server');
  assert.match(workflow, /run_playwright tests\/e2e\/verify-app-schema-pages\.spec\.mjs/,
    'the verifier audit runs alone so unrelated parallel page loads cannot pollute its server-side log');
  assert.match(workflow, /schema_specs=\$\(printf/);
});
