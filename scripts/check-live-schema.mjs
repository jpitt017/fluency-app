#!/usr/bin/env node
/**
 * Fails when the live Supabase project is missing any object the app uses.
 * Uses the read-only verify_app_schema() RPC from migrations 0024/0026, which
 * compares tables, columns, functions, RLS policies, triggers and storage
 * buckets against the inventory parsed from the repo migrations.
 *
 * verify_app_schema() is restricted to service_role. Its dedicated CI secret is
 * passed only to that RPC call; the placement safe-view row counts continue to
 * use the read-only anon key. The script fails closed and never falls back to
 * the app's NEXT_PUBLIC settings.
 */

import { createClient as supabaseCreateClient } from '@supabase/supabase-js';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function checkLiveSchema({
  env = process.env,
  createClient = supabaseCreateClient,
  logger = console,
} = {}) {
  const url = env.SUPABASE_LIVE_URL;
  const anonKey = env.SUPABASE_LIVE_ANON_KEY;
  const schemaCheckServiceRoleKey = env.SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY;

  if (!url || !anonKey || !schemaCheckServiceRoleKey) {
    throw new Error(
      'Live schema check requires SUPABASE_LIVE_URL, SUPABASE_LIVE_ANON_KEY, and the dedicated SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY.',
    );
  }

  // Keep the service-role credential on the schema RPC client only. The two
  // unrelated safe-view row checks below use the anon client.
  const schemaClient = createClient(url, schemaCheckServiceRoleKey);
  const anonClient = createClient(url, anonKey);
  const { data, error } = await schemaClient.rpc('verify_app_schema');

  if (error) throw new Error(`verify_app_schema failed: ${error.message}`);

  const sections = [
    ['tables', 'missing_tables'],
    ['columns', 'missing_columns'],
    ['functions', 'missing_functions'],
    ['RLS policies', 'missing_policies'],
    ['triggers', 'missing_triggers'],
    ['storage buckets', 'missing_buckets'],
  ];

  const problems = sections
    .map(([label, key]) => {
      const missing = data?.[key];
      if (!Array.isArray(missing)) return `${key}: RPC did not return a list`;
      if (missing.length === 0) return null;
      const preview = missing.slice(0, 8).join(', ');
      const suffix = missing.length > 8 ? ` (+${missing.length - 8} more)` : '';
      return `missing ${label}: ${preview}${suffix}`;
    })
    .filter(Boolean);

  if (data?.covered !== true || problems.length > 0) {
    throw new Error(`Live schema does not match the expected objects: ${problems.join('; ') || 'covered=false'}`);
  }

  const { count, error: placementError } = await anonClient
    .from('placement_questions_safe')
    .select('*', { count: 'exact', head: true })
    .eq('version', 'v2');
  if (placementError) throw new Error(`placement_questions_safe check failed: ${placementError.message}`);
  if (count === null || count < 24) {
    throw new Error(`placement_questions_safe has ${count ?? 'unknown'} rows; expected at least 24`);
  }
  logger.log(`PASS: placement_questions_safe has ${count} v2 rows (minimum 24).`);

  const { count: textCount, error: textError } = await anonClient
    .from('placement_texts_safe').select('*', { count: 'exact', head: true });
  if (textError) throw new Error(`placement_texts_safe check failed: ${textError.message}`);
  if (textCount === null || textCount < 2) {
    throw new Error(`placement_texts_safe has ${textCount ?? 'unknown'} rows; expected at least 2`);
  }
  logger.log(`PASS: placement_texts_safe has ${textCount} rows (minimum 2).`);

  const checked = data?.checked ?? {};
  logger.log(
    'PASS: live schema matches expected tables, columns, functions, RLS policies, triggers and buckets ' +
      `(${JSON.stringify(checked)}).`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkLiveSchema().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
