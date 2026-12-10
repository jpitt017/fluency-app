import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import YAML from 'yaml';
import { checkLiveSchema } from '../../scripts/check-live-schema.mjs';

const url = 'https://live-project.example.invalid';
const anonKey = 'anon-test-key';
const serviceRoleKey = 'dedicated-schema-check-key';
const coveredSchema = {
  covered: true,
  missing_tables: [],
  missing_columns: [],
  missing_functions: [],
  missing_policies: [],
  missing_triggers: [],
  missing_buckets: [],
  checked: { tables: 1 },
};

test('the dedicated service-role secret is used only for verify_app_schema; safe-view checks use anon', async () => {
  const createdClients = [];
  const rpcCalls = [];
  const tableCalls = [];
  const schemaClient = {
    async rpc(name) {
      rpcCalls.push(name);
      return { data: coveredSchema, error: null };
    },
  };
  const anonClient = {
    from(table) {
      tableCalls.push(table);
      if (table === 'placement_questions_safe') {
        return {
          select(_columns, options) {
            assert.deepEqual(options, { count: 'exact', head: true });
            return {
              async eq(column, value) {
                assert.equal(column, 'version');
                assert.equal(value, 'v2');
                return { count: 24, error: null };
              },
            };
          },
        };
      }
      assert.equal(table, 'placement_texts_safe');
      return {
        async select(_columns, options) {
          assert.deepEqual(options, { count: 'exact', head: true });
          return { count: 2, error: null };
        },
      };
    },
  };
  const createClient = (clientUrl, key) => {
    createdClients.push({ clientUrl, key });
    if (key === serviceRoleKey) return schemaClient;
    if (key === anonKey) return anonClient;
    throw new Error('unexpected credential passed to Supabase client');
  };

  await checkLiveSchema({
    env: {
      SUPABASE_LIVE_URL: url,
      SUPABASE_LIVE_ANON_KEY: anonKey,
      SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY: serviceRoleKey,
    },
    createClient,
    logger: { log() {} },
  });

  assert.deepEqual(createdClients, [
    { clientUrl: url, key: serviceRoleKey },
    { clientUrl: url, key: anonKey },
  ]);
  assert.deepEqual(rpcCalls, ['verify_app_schema']);
  assert.deepEqual(tableCalls, ['placement_questions_safe', 'placement_texts_safe']);
});

test('the live-schema check fails closed when its dedicated service-role secret is missing', async () => {
  let created = false;
  await assert.rejects(
    checkLiveSchema({
      env: { SUPABASE_LIVE_URL: url, SUPABASE_LIVE_ANON_KEY: anonKey },
      createClient() { created = true; throw new Error('must not construct a client'); },
      logger: { log() {} },
    }),
    /SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY/,
  );
  assert.equal(created, false);
});

test('the service-role credential was already granted on the pre-0071 schema', () => {
  const previousGrant = readFileSync('supabase-b1-b2/migrations/0024_reconcile_live_schema.sql', 'utf8');
  assert.match(previousGrant, /grant execute on function public\.verify_app_schema\(\) to anon, authenticated, service_role;/i);
});

test('the workflow exposes the dedicated secret only to the main/schedule/manual live-schema step', () => {
  const source = readFileSync('.github/workflows/ci.yml', 'utf8');
  const workflow = YAML.parse(source);
  const job = workflow.jobs['live-schema-check'];
  assert.equal(
    job.if,
    "github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')",
  );
  assert.equal(job.environment.name, 'live-schema-check', 'the dedicated secret is environment-scoped');
  assert.equal(job.env, undefined, 'the key is not available to every step in the job');
  const step = job.steps.find(({ name }) => name === 'Check live Supabase schema');
  assert.ok(step);
  assert.equal(
    step.env.SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY,
    '${{ secrets.SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY }}',
  );
  assert.equal(
    (source.match(/secrets\.SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY/g) ?? []).length,
    1,
    'the credential is referenced only by the live-schema check step',
  );
  assert.equal(step.env.SUPABASE_LIVE_URL, 'https://ebzmkhrssgnzmixfsuso.supabase.co', 'the privileged check has a fixed live target');
  assert.equal(step.env.SUPABASE_LIVE_ANON_KEY, '${{ secrets.SUPABASE_LIVE_ANON_KEY }}', 'the anon key cannot fall back to a test-project key');
  assert.doesNotMatch(source, /secrets\.NEXT_PUBLIC_SUPABASE_URL|secrets\.NEXT_PUBLIC_SUPABASE_ANON_KEY/);
});
