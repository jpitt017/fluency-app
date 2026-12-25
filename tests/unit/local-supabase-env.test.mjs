import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportLocalSupabaseEnv } from '../../scripts/export-local-supabase-env.mjs';
import { E2E_LOCAL_PROJECT_URL } from '../../scripts/assert-e2e-supabase-target.mjs';

function capture() {
  const chunks = [];
  return { chunks, stdout: { write: (chunk) => chunks.push(chunk) }, text: () => chunks.join('') };
}

const goodStatus = () => ({
  API_URL: E2E_LOCAL_PROJECT_URL,
  PUBLISHABLE_KEY: 'local-publishable-key',
  SECRET_KEY: 'local-secret-key',
  ANON_KEY: 'local-anon-key',
  SERVICE_ROLE_KEY: 'local-service-role-key',
  DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
});

test('exports the new key type by default, under the same setting names', () => {
  const lines = exportLocalSupabaseEnv(goodStatus(), { stdout: capture().stdout });
  assert.deepEqual(lines, [
    `E2E_SUPABASE_URL=${E2E_LOCAL_PROJECT_URL}`,
    'E2E_SUPABASE_ANON_KEY=local-publishable-key',
    'E2E_SUPABASE_SERVICE_ROLE_KEY=local-secret-key',
    'E2E_SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY=local-publishable-key',
    'E2E_SUPABASE_OTHER_SERVICE_ROLE_KEY=local-service-role-key',
  ]);
  const oldOnly = { ...goodStatus(), PUBLISHABLE_KEY: undefined, SECRET_KEY: undefined };
  assert.throws(() => exportLocalSupabaseEnv(oldOnly, { stdout: capture().stdout }), /missing API_URL, PUBLISHABLE_KEY/, 'never falls back to the old type in silence');
  assert.throws(() => exportLocalSupabaseEnv(goodStatus(), { stdout: capture().stdout, keys: 'constructor' }), /must be new or old/);
});

test('exports the old key type on request', () => {
  const out = capture();
  const lines = exportLocalSupabaseEnv(goodStatus(), { stdout: out.stdout, keys: 'old' });
  assert.deepEqual(lines, [
    `E2E_SUPABASE_URL=${E2E_LOCAL_PROJECT_URL}`,
    'E2E_SUPABASE_ANON_KEY=local-anon-key',
    'E2E_SUPABASE_SERVICE_ROLE_KEY=local-service-role-key',
    'E2E_SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon-key',
    'E2E_SUPABASE_OTHER_SERVICE_ROLE_KEY=local-secret-key',
  ]);
  assert.equal(out.text(), `${lines.join('\n')}\n`, 'one newline-terminated block for $GITHUB_ENV');
});

test('accepts the lowercase key spellings older status output used', () => {
  const out = capture();
  const lines = exportLocalSupabaseEnv({
    api_url: E2E_LOCAL_PROJECT_URL,
    anon_key: 'a',
    service_role_key: 's',
    db_url: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  }, { stdout: out.stdout, keys: 'old' });
  assert.equal(lines[1], 'E2E_SUPABASE_ANON_KEY=a');
});

test('fails closed on a surprising status instead of exporting it', () => {
  const cases = [
    [null, /must be a JSON object/],
    [{}, /missing API_URL/],
    [{ ...goodStatus(), API_URL: 'https://another-project.supabase.co' }, /expected http:\/\/127\.0\.0\.1:54321/],
    [{ ...goodStatus(), API_URL: 'http://127.0.0.1:54399' }, /expected http:\/\/127\.0\.0\.1:54321/],
    [{ ...goodStatus(), DB_URL: 'postgresql://postgres:postgres@db.example:5432/postgres' }, /may not use/],
    [{ ...goodStatus(), DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/other' }, /may not use/],
    [{ ...goodStatus(), PUBLISHABLE_KEY: '' }, /missing API_URL/],
    [{ ...goodStatus(), SECRET_KEY: 'x\ny' }, /newline/],
    [{ ...goodStatus(), SERVICE_ROLE_KEY: 'x\ny' }, /newline/],
    [{ ...goodStatus(), DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres?host=evil' }, /may not use/],
  ];
  for (const [status, pattern] of cases) {
    assert.throws(() => exportLocalSupabaseEnv(status, { stdout: capture().stdout }), pattern, JSON.stringify(status));
  }
});
