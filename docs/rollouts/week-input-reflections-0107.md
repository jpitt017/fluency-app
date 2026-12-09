# Week input reflections — migration 0107

## Scope

`week_input_reflections` stores optional, unmarked reading/listening responses by
learner, week and skill. It is separate from checked input answers, weekly
writing drafts and completion records. It does not affect marks, Review,
completion, unlocks or AI usage. There is no backfill.

Migration `0107_week_input_reflections.sql` is additive. It creates one
owner-scoped table, grants authenticated CRUD behind four `auth.uid() =
user_id` RLS policies, grants service-role access for test/reset tooling, adds
the pending-deletion guard and `updated_at` trigger, and extends the existing
schema and learner-data deletion guards by exact-anchor patch. It changes no
existing table, storage policy or app privilege. If either function anchor has
drifted, the migration aborts rather than replacing the function with a stale
copy.

## Rolling deployment

- Old app on the new schema: old code does not use the new table. Its existing
  `delete_my_learning_data()` call keeps its signature and additionally clears
  reflections; `verify_app_schema()` retains its current body and includes the
  new declared objects.
- New app on the old schema: reflection reads, saves and clears treat a missing
  relation as `supported: false`. The week tasks still work, and the UI says the
  response is not saved rather than claiming success. Account-level reflection
  persistence is temporarily unavailable until the migration is applied.
- The page and API use the authenticated learner client. Teachers do not get a
  read policy for reflections; anon has no table privileges or policy.

## Apply and rollback

Do not apply this draft to the live project from the working branch. Review and
merge it first, then use the protected **Apply reviewed migration** workflow
against the exact `main` commit and SHA-256. Before a live apply, capture the
current `pg_get_functiondef()` output for `delete_my_learning_data()` and
`verify_app_schema()` and confirm the two exact anchors match. The migration's
own preconditions also fail closed on anchor drift.

There is no destructive down migration. If the application needs to be rolled
back, deploy the older app and leave the table, grants, policies and function
patch in place: old app instances ignore the table, while the database delete
function continues to remove the learner's reflection data. Do not drop the
table as a rollback, because it may contain learner responses. A failed apply
is transactional and should be fixed in a new reviewed migration rather than
manually editing live state.

## Verification

The CI isolated migration job replays all migrations through 0107, runs
`tests/database/week-input-reflections-0107.sql` and
`tests/database/delete-learning-data.sql`, re-applies 0107 and repeats both
proofs. The acceptance SQL runs only against the disposable replay database and
rolls back its fixtures. Unit compatibility evidence is recorded in
`tests/migration-compatibility.json` for both app/schema directions.
