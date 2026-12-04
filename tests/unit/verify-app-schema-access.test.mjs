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
