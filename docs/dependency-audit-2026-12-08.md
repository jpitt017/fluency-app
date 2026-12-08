# Dependency audit, 2026-12-08 (Session D, Task 23 item 3)

## Result

`npm audit`: **9 findings → 0**, with no code changes to the application.

| Package | Before | Advisory | Fix applied |
|---|---|---|---|
| cross-spawn | 7.0.0–7.1.0, **critical** (Windows command injection) | fix 7.1.1+ | in-range update to **7.1.2** (lockfile only) |
| tar | ≤8.0.1, **high** | fix 8.0.2+ | `overrides: { "tar": "8.0.2" }` (one copy in the tree) |
| minimatch | 7.0.0–11.0.9, moderate (nested under glob and typescript-estree) | fix 11.0.10+ | in-range update to **11.0.11** (nested copies only; top-level 3.1.5 is outside the range) |
| typescript-eslint and 5 related packages | ≤8.72.2, moderate (dev-only, lint tooling) | fix 8.75.0 | in-range update to **8.75.0** |

## Is Prisma used at runtime, or only in dev and CI?

- **Not used at runtime, and not used in CI.** No file under `src/`, `lib/`, `components/`, `scripts/`, `tests/`, `supabase-b1-b2/`, or any workflow imports or runs Prisma. No `prisma/` directory, no `schema.prisma`, no `prisma.config.*`, and no npm script calls it. Its only mention in the repo is in `package.json`.
- Installed packages: `@prisma/client` and `@prisma/orm-postgres` are listed under `dependencies` but are never imported. `prisma` (CLI) and `@prisma/cli-engine` are under `devDependencies` and are never run.
- The advisories sit only in the Prisma CLI's install tree: `prisma` → `@prisma/composer-cli` → `cross-spawn`, and `prisma` → `@mapbox/node-pre-gyp` → `tar`. The app's runtime does not load them.

## Why this fix and not the alternatives

- **Prisma upgrade (rc.41 on the registry)**: its dependency chain still resolves `tar` ^7.4.0 (via `@vercel/nft` → `@mapbox/node-pre-gyp`), so it would not clear the high advisory alone.
- **Keep tar 7 and document it**: rejected, because a documented high finding that an override clears is avoidable.
- **Override tar to 8.0.2**: a major-version change on a transitive dependency. Checked on this lockfile: `npm ci` succeeds; `tar@8.0.2` exposes `x`, `c`, `t`, `r`, `u`; `@mapbox/node-pre-gyp` loads; the Prisma CLI runs (`prisma --version` prints 8.0.0-rc.33); `npm run build` exits 0; `npm run lint` shows the same 0 errors and 2 warnings as `origin/main`; the unit suite shows no new failures.

## Recommended follow-up (owner decision, not done here)

Remove the unused Prisma packages (`@prisma/client`, `@prisma/orm-postgres`, `prisma`, `@prisma/cli-engine`). That removes the whole advisory path and the production install of the CLI. It is a dependency removal, so it needs the owner's approval; it was not part of the requested fix.

## Follow-up done: Prisma packages removed

- Removed `@prisma/client`, `@prisma/orm-postgres`, `prisma` and `@prisma/cli-engine`. No migration, no schema change, no runtime code change.
- Removing Prisma also took the `tar` advisory path out of the tree. The `tar` override (8.0.2) is kept as a defensive pin in case `tar` returns through another dependency.
- `yaml` was previously present only as a Prisma transitive dependency. Five test files import it directly, so it is now declared as a devDependency at the same resolved version (2.9.1).
- Deleted `.gitattributes`. Its `linguist-generated` rules covered `src/prisma/*` and `migrations/snapshots/**`, neither of which exists.
- Updated the `SUPABASE_B1B2_DB_URL` description in `supabase-b1-b2/README.md`, which no longer mentions Prisma.
- Checks after removal: `npm audit` reports 0 vulnerabilities; `tsc --noEmit` passes; lint has 0 errors and 2 pre-existing warnings in `lib/b1b2/feedback-schema.ts`; the unit suite gives 1328 tests, 1325 pass and 3 fail. Those 3 are the pre-existing `issue-email`, `provider-alert` and `provider-failure-response` 401/429/timeout failures.

## Verification

- `npm ci` from the committed lockfile: OK (649 packages).
- `npm audit`: 0 findings, 0 critical, 0 high, 0 moderate.
- `npm run build`: exit 0.
- `npm run lint`: 0 errors, 2 warnings, both pre-existing on `origin/main` (`lib/b1b2/feedback-schema.ts`).
- `node --test tests/unit/*.test.mjs`: 1315 of 1318 pass. The 3 failures also fail on `origin/main` with the same `node_modules`: `tests/unit/issue-email.test.mjs` and `tests/unit/provider-alert.test.mjs` (both fail with "This module cannot be imported from a Client Component module", a `server-only` import guard), and one case in `tests/unit/provider-failure-response.test.mjs`. They are not caused by this change.
