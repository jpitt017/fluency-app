import { createHash } from 'node:crypto';
import { BackupProblem } from './common.mjs';

// Schemas that Supabase makes and looks after. All others belong to the app.
const SUPABASE_SCHEMAS = ['auth', 'storage', 'extensions', 'graphql', 'graphql_public', 'realtime', '_realtime', 'supabase_functions',
  '_analytics', '_supavisor', 'vault', 'pgbouncer', 'pgsodium', 'pgsodium_masks', 'net', 'cron', 'pgmq', 'pgtle', 'information_schema'];
const ACCOUNT_TABLES = ['"auth"."users"', '"auth"."identities"', '"auth"."mfa_factors"', '"storage"."buckets"', '"storage"."objects"'];
// Sign-in sessions, one-time codes, logs and Supabase's own version lists.
export const NOT_NEEDED = /^"(auth"\."(sessions|refresh_tokens|one_time_tokens|flow_state|mfa_amr_claims|mfa_challenges|webauthn_challenges|oauth_client_states|saml_relay_states|audit_log_entries|schema_migrations|instances)|storage"\."(migrations|bucket_lifecycle_states|s3_multipart_uploads|s3_multipart_uploads_parts|lifecycle_abandoned_artifacts)|supabase_functions"\."migrations|_?realtime"\..*|_supavisor"\..*|_analytics"\..*)"$/;

/** What is in the database, from one read-only moment. */
export async function inspectDatabase(read, onTable = () => {}) {
  const schemas = (await read(`select n.nspname as name from pg_catalog.pg_namespace n
    where n.nspname !~ '^pg_' and n.nspname <> all($1) and not exists (
      select 1 from pg_catalog.pg_depend d where d.objid = n.oid and d.classid = 'pg_catalog.pg_namespace'::regclass and d.deptype = 'e') order by 1`, [SUPABASE_SCHEMAS])).map((row) => row.name);
  if (!schemas.includes('public')) throw new BackupProblem('The app tables were not found.');
  if (schemas.some((name) => !/^[a-z_][a-z0-9_]*$/.test(name))) throw new BackupProblem('A database schema has an unusual name. Ask for help before you trust this tool.');
  const all = await read(`select '"' || n.nspname || '"."' || c.relname || '"' as name, n.nspname as schema
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema' and not exists (
      select 1 from pg_catalog.pg_depend d where d.objid = c.oid and d.classid = 'pg_catalog.pg_class'::regclass and d.deptype = 'e' and n.nspname = any($1)) order by 1`, [schemas]);
  const saved = (table) => schemas.includes(table.schema) || ACCOUNT_TABLES.includes(table.name);
  const count = async (name) => Number((await read(`select count(*) as rows from ${name}`))[0].rows);
  const tables = [];
  for (const table of all.filter(saved)) { onTable(table.name); tables.push({ name: table.name, rows: await count(table.name) }); }
  if (ACCOUNT_TABLES.some((name) => name !== '"auth"."mfa_factors"' && !tables.some((table) => table.name === name))) throw new BackupProblem('The login accounts or the list of files were not found.');
  const notSaved = [];
  for (const table of all.filter((item) => !saved(item) && !NOT_NEEDED.test(item.name))) {
    let rows = null;
    const [{ ok }] = await read(`select pg_catalog.has_table_privilege($1, 'select') as ok`, [table.name]);
    if (ok) rows = await count(table.name);
    if (rows !== 0) notSaved.push({ name: table.name, rows });
  }
  // to_jsonb: older projects do not have the columns for file versions.
  const files = await read(`select o.bucket_id as bucket, o.name as path, (o.metadata->>'size')::bigint as size
    from "storage"."objects" o where pg_catalog.to_jsonb(o)->>'archived_at' is null
      and coalesce(pg_catalog.to_jsonb(o)->>'is_delete_marker', 'false') = 'false' order by 1, 2`);
  const [{ old }] = await read(`select count(*)::int as old from "storage"."objects" o where pg_catalog.to_jsonb(o)->>'archived_at' is not null`);
  if (old) notSaved.push({ name: 'old versions of files', rows: old });
  const accounts = (await read('select id::text from "auth"."users" order by 1')).map((row) => row.id);
  const [{ marked }] = await read(`select count(*)::int as marked from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'data_deletion_completed_at'`);
  const deletions = marked ? (await read('select id::text as "userId", data_deletion_completed_at as "completedAt" from "public"."profiles" where data_deletion_completed_at is not null order by 1'))
    .map((row) => ({ userId: row.userId, completedAt: row.completedAt.toISOString() })) : [];
  return {
    schemas, tables, notSaved, accounts, deletions, files: files.map((file) => ({ ...file, size: file.size === null ? null : Number(file.size) })),
    extras: await readExtras(read, schemas), rules: await readRules(read, schemas),
  };
}

/** App rules that sit on Supabase's own tables. pg_dump leaves these out. */
async function readExtras(read, schemas) {
  const extensions = await read(`select e.extname as name, n.nspname as schema from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
    where n.nspname = any($1) or n.nspname = 'extensions' order by 1`, [schemas]);
  const triggers = await read(`select pg_catalog.pg_get_triggerdef(t.oid) as sql from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_proc p on p.oid = t.tgfoid join pg_catalog.pg_namespace f on f.oid = p.pronamespace
    where not t.tgisinternal and n.nspname in ('auth', 'storage') and f.nspname = any($1) order by 1`, [schemas]);
  const policies = await read(`select pg_catalog.format('create policy %I on %I.%I as %s for %s to %s', p.policyname, p.schemaname, p.tablename, p.permissive, p.cmd,
      (select pg_catalog.string_agg(case when r = 'public' then 'public' else pg_catalog.quote_ident(r) end, ', ') from pg_catalog.unnest(p.roles) r))
      || coalesce(' using (' || p.qual || ')', '') || coalesce(' with check (' || p.with_check || ')', '') as sql
    from pg_catalog.pg_policies p where p.schemaname in ('auth', 'storage') order by 1`);
  return { extensions, sql: [...triggers, ...policies].map((row) => row.sql) };
}

/**
 * A fingerprint of who may do what, so that a restore cannot quietly give
 * learners more access than the live app does.
 */
export async function readRules(read, schemas) {
  const inApp = 'n.nspname = any($1)';
  const own = (oid, catalog) => `not exists (select 1 from pg_catalog.pg_depend d where d.objid = ${oid} and d.classid = 'pg_catalog.${catalog}'::regclass and d.deptype = 'e')`;
  const acl = (list) => `(select pg_catalog.string_agg(x, ' ' order by x) from (select coalesce(pg_catalog.pg_get_userbyid(nullif(a.grantee, 0)), 'PUBLIC') || ':' || a.privilege_type || ':' || a.is_grantable as x from pg_catalog.aclexplode(${list}) a) y)`;
  const queries = {
    tables: `select n.nspname, c.relname, c.relkind::text, c.relrowsecurity, c.relforcerowsecurity, c.reloptions::text, ${acl("coalesce(c.relacl, pg_catalog.acldefault(case when c.relkind = 'S' then 's' else 'r' end::\"char\", c.relowner))")} as acl
      from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where ${inApp} and c.relkind in ('r','p','v','m','S') and ${own('c.oid', 'pg_class')}`,
    columns: `select n.nspname, c.relname, a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_catalog.pg_get_expr(b.adbin, b.adrelid), ${acl('a.attacl')} as acl
      from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      left join pg_catalog.pg_attrdef b on b.adrelid = a.attrelid and b.adnum = a.attnum
      where ${inApp} and a.attnum > 0 and not a.attisdropped and c.relkind in ('r','p','v','m') and ${own('c.oid', 'pg_class')}`,
    functions: `select n.nspname, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid), p.prosecdef, p.proconfig::text, pg_catalog.md5(p.prosrc), ${acl("coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))")} as acl
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where ${inApp} and ${own('p.oid', 'pg_proc')}`,
    policies: `select p.schemaname, p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check from pg_catalog.pg_policies p where p.schemaname = any($1) or p.schemaname in ('auth', 'storage')`,
    triggers: `select n.nspname, c.relname, pg_catalog.pg_get_triggerdef(t.oid), t.tgenabled::text from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace join pg_catalog.pg_proc p on p.oid = t.tgfoid join pg_catalog.pg_namespace f on f.oid = p.pronamespace
      where not t.tgisinternal and (${inApp} or (n.nspname in ('auth', 'storage') and f.nspname = any($1)))`,
    constraints: `select n.nspname, c.relname, k.conname, pg_catalog.pg_get_constraintdef(k.oid) from pg_catalog.pg_constraint k join pg_catalog.pg_class c on c.oid = k.conrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace where ${inApp}`,
    indexes: `select i.schemaname, i.tablename, i.indexname, i.indexdef from pg_catalog.pg_indexes i where i.schemaname = any($1)`,
    defaults: `select n.nspname, d.defaclobjtype::text, ${acl('d.defaclacl')} as acl from pg_catalog.pg_default_acl d join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
      where ${inApp} and pg_catalog.pg_get_userbyid(d.defaclrole) = 'postgres'`,
  };
  const rules = {};
  for (const [name, sql] of Object.entries(queries)) {
    const lines = (await read(sql, [schemas])).map((row) => JSON.stringify(Object.values(row))).sort();
    rules[name] = { count: lines.length, sha256: createHash('sha256').update(lines.join('\n')).digest('hex') };
  }
  return rules;
}
