# Change to the new Supabase keys

Supabase will stop the old `anon` and `service_role` keys in early 2027. It has not given an exact day. The new keys are:

| Old key | New key | Begins with |
|---|---|---|
| `anon` | publishable key | `sb_publishable_` |
| `service_role` | secret key | `sb_secret_` |

The app works with both types. **The names of the settings stay the same.** Only the values change.

## Before you start

- The pull request that adds this page is merged, and the live site has that version. Do not change a key before that.
- Choose a quiet hour. Do not merge anything else until step 4 is finished.
- Copy a key only from Supabase into Vercel or GitHub. Never put a key in a chat, an email, a file or a pull request.
- Do not touch **JWT Keys** (signing keys, JWT secret) in Supabase. A change there can sign every learner out. It is not part of this work.

## Step 1. Supabase: make the new keys

1. Open the project → **Settings → API Keys**.
2. If you see **Create new API keys**, press it. This makes one publishable key and one secret key. The old keys still work.
3. Make three secret keys, one for each place: `vercel_app`, `github_actions` and `schema_check`. If one leaks, you can then delete only that one.

**Check:** you see one publishable key and the three secret keys. The old keys are still on. Nothing has changed for learners.

## Step 2. Vercel: test on a Preview first

1. Open the project → **Settings → Environment Variables**. Change these two values for **Preview** only. If one row is for Preview and Production, take Preview out of that row and add a new row, with the same name, for Preview.

   | Name | New value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | the secret key `vercel_app` |

   Look twice: the name with `NEXT_PUBLIC_` is public. **Never put a secret key there.**
2. **Deployments** → the newest Preview → **⋯ → Redeploy**. Turn off **Use existing Build Cache** and **Use project's Ignore Build Step**. If you leave the second one on, Vercel cancels the build, because no file has changed.

**Check:** the build is **Ready**, not **Canceled**. Open the Preview with a test account, never a learner's account: the Preview uses the live database. Sign in, write a few words, record and play a short talk, and send a "Problem? Tell us" report.

## Step 3. Vercel: change Production

1. Change the same two values for **Production**. The live site does not change yet.
2. **Deployments** → the current Production deployment → **⋯ → Redeploy**, with the same two boxes off.

**Check:**

1. The new deployment is **Ready** and is the current one.
2. In a private window, open the live site and sign in with the test account. Press F12 → **Network**, filter by `supabase.co`, and click one request. The `apikey` header begins with `sb_publishable_`.
3. Record and play a short talk. This uses the secret key.
4. The next morning, open **Logs** in Vercel and filter by `/api/cron`. `/api/cron/retention` (04:00 UTC) and `/api/cron/deletion-safety` (05:00 UTC) both show 200.

## Step 4. GitHub: change the secrets

Open **Settings → Secrets and variables → Actions**, and also **Settings → Environments** (`production` and `live-schema-check`). If a name is in two places, change both.

| Name | New value |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | the secret key `github_actions` |
| `SUPABASE_LIVE_ANON_KEY` | the publishable key |
| `SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY` (in `live-schema-check`) | the secret key `schema_check` |

**Check:**

1. **Actions → CI → Run workflow**, on `main`, with the live prompt box off. The job **live-schema-check** is green. It uses the last two keys.
2. **Actions → Review-card clean-up → Run workflow**, mode **report**. It is green. It only reads, and it uses the first key.

## Step 5. Wait 14 days with both key types on

- Old open tabs still have the old key. They work only while the old keys are on.
- In these 14 days, the daily jobs and the nightly CI run many times with the new keys.
- Look for other places with an old key: `.env` files on your computer, your notes, and **Edge Functions** and **Database → Webhooks** in Supabase. This repo has no code for those two.

If Supabase gives an end date that is sooner, finish step 6 before that date.

## Step 6. Supabase: turn the old keys off

1. **Settings → API Keys** → the old (legacy) keys. If the page shows when they were last used, check that nobody has used them in the last 24 hours. Supabase's guide says to check this yourself.
2. Choose an hour when nobody is studying. Turn the old keys off. Both go off together. You can turn them on again.

**Check:** do the checks of steps 3 and 4 again. If something fails, turn the old keys on again at once.

## If something breaks

| When | What to do |
|---|---|
| Step 2 | Nothing to repair: learners do not use the Preview. |
| After step 3 | **Vercel → Deployments → Instant Rollback** to the deployment before. It still has the old values, so no build is needed. Then put the old values back in **Environment Variables** too. After a rollback, new merges do not go live until you promote a deployment. |
| Rollback is not possible | Put the old values back and redeploy, as in step 3. The old values are in Supabase → **Settings → API Keys**. |
| After step 4 | Put the old value back in GitHub. Learners do not notice. |
| After step 6 | Turn the old keys on again in Supabase. Do this first. |

Going back works only while the old keys are on. Do not delete a new key while Vercel or GitHub uses it: it stops at once.

## What learners notice

| Learner | During the change (steps 3–5) | After the old keys are off (step 6) |
|---|---|---|
| Signed in | Stays signed in. A session does not depend on the key type. | Stays signed in. |
| Has the app open | Can go on working and saving. The next page load brings the new key. | A tab from before step 3 that was never loaded again can no longer talk to Supabase directly. After about an hour, when its session runs out, it signs the learner out. Loading the page again (and, if needed, signing in) repairs it. |
| Is deleting their data | The deletion finishes. See below. | The same. |

## "Delete my data" and the key

`src/app/api/account/delete-data/route.ts` signs a receipt with the service key. The browser keeps the receipt until the deletion is finished.

- **The deletion is not finished when the key changes.** The new server cannot check the signature. It looks in the database: if this learner has exactly this deletion waiting, it finishes it. This also works if you go back to the old key.
- **The deletion was finished, but the browser never got the answer.** After the key change, the server cannot prove this, so it deletes nothing. The learner reads that the deletion may already be finished, and must type DELETE again to delete newer work.

## Every place that uses a key

| Setting | Where |
|---|---|
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `utils/supabase/client.ts`, `utils/supabase/server.ts`, `src/proxy.ts`, `src/app/auth/callback`, `src/app/api/checkpoints/*`, `src/app/api/stripe/checkout` |
| `SUPABASE_SERVICE_ROLE_KEY` (app) | `utils/supabase/admin.ts` (all server routes), `src/app/api/cron/retention`, `src/app/api/stripe/webhook`, `src/app/api/account/delete-data` |
| `SUPABASE_SERVICE_ROLE_KEY` (GitHub and by hand) | the workflows `course-audio`, `cleanup-review-cards` and `remove-approved-review-cards` with their scripts; `scripts/test-production-issue.mjs`; `tests/production/*` |
| `SUPABASE_LIVE_ANON_KEY`, `SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY` | `ci.yml` (`live-schema-check`), `scripts/check-live-schema.mjs` |
| no setting: a temporary key `backup_temp` | the private backup tool, [`PRIVATE_BACKUP.md`](PRIVATE_BACKUP.md). It already uses only a new secret key. |
| `E2E_SUPABASE_*` | the local test stack only: `scripts/export-local-supabase-env.mjs` and the browser tests |

Rules for new code:

- Use `createClient` from the Supabase library. It sends each key type correctly.
- A new key is not a JWT. Never read it as one, and never send it only in `Authorization`. In a hand-made request, put it in `apikey`.
- Supabase refuses a secret key from a browser, so never pass a browser's `User-Agent` on with it.
- Never check the length or the first letters of a key to decide what the app does.

## Test both types on your computer

`supabase start` gives both types. The tests use the new type. For the old type:

```bash
node scripts/export-local-supabase-env.mjs supabase-status.json --keys=old
```

`tests/e2e/supabase-key-change.spec.mjs` starts a deletion with one key type and finishes it with the other.
