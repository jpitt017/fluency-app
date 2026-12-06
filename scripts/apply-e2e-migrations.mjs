import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { assertE2ESupabaseTarget } from './assert-e2e-supabase-target.mjs';

/**
 * Incrementally apply repository migrations to the isolated E2E project.
 *
 * This replaces the old every-run schema rebuild (`drop schema public
 * cascade` + full replay), which hammered the shared E2E project with
 * hundreds of DDL statements per CI run and kept it unhealthy. Full replays
 * still happen, but only on the disposable local Postgres in the
 * `isolated-deletion` CI job — never on `fluency-app-e2e`.
 *
 * `supabase db push` already applies only versions missing from the remote
 * migration history, so it is incremental by construction. The missing piece
 * was drift detection: Supabase history records version + name, not file
 * content, so editing an already-applied migration file on a PR branch would
 * silently leave the shared schema stale. This script keeps a CI-only
 * bookkeeping table (`public.e2e_ci_migration_hashes`, created here on the
 * E2E project only — never on live, and never via a migration file) mapping
 * version -> SHA-256 of the applied file:
 *
 * - version recorded with the same hash: already applied, skip;
 * - version recorded with a different hash: someone edited an applied
 *   migration — fail loudly instead of testing against a stale schema;
 * - version in remote history with no hash row (applied before this script
 *   existed, or by an interrupted run): record the current file's hash as
 *   the baseline;
 * - version only in remote history (applied by another branch): left in
 *   place. Migrations are additive and backwards-compatible, and the
 *   disposable-DB replay job proves the exact main+PR schema from scratch.
 *
 * The target is pinned by `assertE2ESupabaseTarget`: this script refuses any
 * database URL that is not the isolated E2E project's direct host or its
 * session-pooler tenant, so it can never run against live.
 */

export const E2E_MIGRATION_HASH_TABLE = 'public.e2e_ci_migration_hashes';

const MIGRATION_FILE = /^(\d+)_(.+)\.sql$/;

export function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

/** Local migration files in `dir`, sorted by numeric version then name. */
export function listMigrationFiles(dir) {
  return readdirSync(dir)
    .map((name) => {
      const match = name.match(MIGRATION_FILE);
      if (!match) return null;
      const filePath = path.join(dir, name);
      return {
        version: match[1],
        name: match[2],
        file: filePath,
        sha256: sha256Hex(readFileSync(filePath)),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.version.localeCompare(b.version) || a.name.localeCompare(b.name));
}

/**
 * Pure plan: which local versions to apply, which to baseline-record, which
 * drifted, and which remote versions have no local file.
 */
export function planIncrementalApply({ local, remoteVersions, recordedHashes }) {
  const remote = new Set(remoteVersions);
  const localVersions = new Set(local.map((file) => file.version));
  const apply = [];
  const baseline = [];
  const drift = [];
  for (const file of local) {
    const recorded = recordedHashes.get(file.version);
    if (recorded !== undefined && recorded !== file.sha256) {
      drift.push({ ...file, recordedSha256: recorded });
    } else if (!remote.has(file.version)) {
      apply.push(file);
    } else if (recorded === undefined) {
      baseline.push(file);
    }
  }
  const extraneous = [...remote].filter((version) => !localVersions.has(version)).sort();
  return { apply, baseline, drift, extraneous };
}

async function defaultConnect(connectionString) {
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

function defaultRunPush({ workdir, dbUrl }) {
  return new Promise((resolve, reject) => {
    const child = spawn('supabase', ['--workdir', workdir, 'db', 'push', '--db-url', dbUrl, '--include-all', '--yes'], {
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`supabase db push exited with code ${code}`));
    });
  });
}

async function readRemoteState(client) {
  const { rows: hashRows } = await client.query(
    `select version, sha256 from ${E2E_MIGRATION_HASH_TABLE}`,
  );
  const recordedHashes = new Map(hashRows.map((row) => [row.version, row.sha256]));
  let remoteVersions = [];
  try {
    const { rows } = await client.query('select version from supabase_migrations.schema_migrations');
    remoteVersions = rows.map((row) => row.version);
  } catch (error) {
    // A brand-new E2E project has no migration history schema yet; db push
    // creates it. Any other failure must fail closed.
    if (!['42P01', '3F000'].includes(error.code)) throw error;
  }
  return { recordedHashes, remoteVersions };
}

export async function applyE2EMigrations({
  env = process.env,
  migrationsDir,
  workdir,
  connect = defaultConnect,
  runPush = defaultRunPush,
  log = console.log,
} = {}) {
  assertE2ESupabaseTarget(env);
  if (!migrationsDir || !workdir) throw new Error('apply-e2e-migrations requires --migrations-dir and --workdir');
  const local = listMigrationFiles(migrationsDir);
  if (!local.length) throw new Error(`No migration files found in ${migrationsDir}`);

  const client = await connect(env.E2E_SUPABASE_DB_URL);
  try {
    await client.query(
      `create table if not exists ${E2E_MIGRATION_HASH_TABLE} (
         version text primary key,
         sha256 text not null,
         recorded_at timestamptz not null default now()
       )`,
    );
    const { recordedHashes, remoteVersions } = await readRemoteState(client);
    const plan = planIncrementalApply({ local, remoteVersions, recordedHashes });

    if (plan.drift.length) {
      const versions = plan.drift.map((file) => `${file.version}_${file.name}`).join(', ');
      throw new Error(
        `Migration drift on the shared E2E project: ${versions} changed after being applied. `
        + 'Never edit an applied migration file; assign a new migration number instead.',
      );
    }
    if (plan.extraneous.length) {
      log(`::warning::E2E schema also has applied version(s) with no local file (from another branch): ${plan.extraneous.join(', ')}. Leaving them in place; migrations are additive.`);
    }
    log(`E2E migrations: ${plan.apply.length} to apply, ${plan.baseline.length} already applied (baseline), ${local.length - plan.apply.length - plan.baseline.length} already applied and unchanged.`);

    if (plan.apply.length) {
      await runPush({ workdir, dbUrl: env.E2E_SUPABASE_DB_URL });
    }

    const toRecord = [...plan.baseline, ...plan.apply];
    for (const file of toRecord) {
      await client.query(
        `insert into ${E2E_MIGRATION_HASH_TABLE} (version, sha256) values ($1, $2)
         on conflict (version) do update set sha256 = excluded.sha256, recorded_at = now()`,
        [file.version, file.sha256],
      );
    }
    return {
      applied: plan.apply.map((file) => file.version),
      baseline: plan.baseline.map((file) => file.version),
      extraneous: plan.extraneous,
    };
  } finally {
    await client.end();
  }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--migrations-dir') { args.migrationsDir = argv[++i]; }
    else if (argv[i] === '--workdir') { args.workdir = argv[++i]; }
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { migrationsDir, workdir } = parseArgs(process.argv.slice(2));
    await applyE2EMigrations({ migrationsDir, workdir });
  } catch (error) {
    console.error(`::error title=E2E migration apply::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
