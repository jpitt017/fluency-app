# Restore the app into a new online project

**Don't hurry. Make a new backup first, if you can.**

If the old project still opens, a new backup saves the newest work of your learners. See
[`PRIVATE_BACKUP.md`](PRIVATE_BACKUP.md). Never delete the old project on the same day.

## Do you need this page?

| Problem | What to do |
|---|---|
| The site is down, but Supabase works | Look at Vercel first. Do not restore. |
| Only the database is wrong, and you have Pro | In Supabase, open **Database**, **Backups**. This is simpler. It does not bring back recordings. |
| The Supabase project is lost or badly damaged | Use this page. |

You need about 1–2 hours. A restore brings back the app **as it was in the backup**. Work that
learners did after it is lost.

If the old app still works, ask your learners to stop before you make the last backup.

## What the tool can and cannot do

- It writes only to a **new, empty** project. It never writes over anything.
- It always refuses the live project: its ID, its address, its host and its keys. If you paste
  the live database password or a live secret key by mistake, it goes only to the new project,
  which refuses it. Nothing is changed.
- It checks the whole backup first. At the end, it compares every row count, file and access rule.
- It does not change the old project, Vercel or GitHub.

## Practise first, with invented learners

Do this once, on a quiet day, so that you know the steps. You need the practice backup
(a ZIP file with invented learners) and its passphrase.

1. Open the ZIP and copy the folder `FluencyPractice` to `C:\Users\YOUR-NAME\`.
2. Do steps 1–3 below, but call the new project `restore-practice`, and use this command:

   ```bat
   node scripts/private-backup/restore-online.mjs --practice --folder "%USERPROFILE%\FluencyPractice"
   ```

3. When it asks for a backup, type `2`. That is the older one. Two invented learners deleted
   their data later, so you will also practise deleting it again.
4. After **COMPLETE**, look at **Table Editor** and **Storage** in the new project if you like.
   Then delete the project `restore-practice`. **Read its name and ID twice.** You cannot undo this.

With `--practice`, the tool refuses a real backup. Without it, the tool refuses the practice backup.

The Free plan allows two active projects. On Pro, an extra project costs about $10 a month,
counted by the hour.

## Step 1. Make a new project

1. In Supabase, click **New project**. Choose the region **West EU (Ireland)**, `eu-west-1`.
2. Let Supabase make the database password. Save it in your password manager as "NEW project".
3. Leave the **Data API** on. Leave **automatic RLS** off: it adds something to the project, and
   then the project is not empty. The backup brings its own access rules.
4. Wait until the project is ready. Do not add anything to it.
5. Copy these three things from the **new** project:
   - the **Project ID**: **Settings**, **General**;
   - the **session pooler host**: **Connect**, **Session pooler**. Copy only the host. It can
     begin with `aws-0` or `aws-1`, so copy your own host exactly;
   - a temporary key: **Settings**, **API Keys**, **Secret keys**. Name it `restore_temp`. It
     begins with `sb_secret_`.

## Step 2. Restore

Open **Command Prompt** and type:

```bat
cd /d "%USERPROFILE%\fluency-app-main"
node scripts/private-backup/restore-online.mjs
```

1. Paste the ID and the host of the new project.
2. Choose the backup and type its passphrase. If it is not your newest one, the tool also asks
   for the passphrase of the newest. That backup shows who deleted their data later.
3. Paste the password and the key. You will see nothing: this is normal.
4. Read what the tool will do. Type the ID of the new project again to start.
5. If learners deleted their data after the backup, type `YES` to delete it again.
6. Wait for the word **COMPLETE**.

If it says **NOT COMPLETE**, nobody may use that project. Make another new project and start
again. The old project and your backup are still the same as before.

## Step 3. Delete the temporary key

In the **new** project, delete the key `restore_temp`.

## Step 4. Set up the login again

A backup does not have these settings. In the **new** project, open **Authentication**:

1. **URL Configuration:** the Site URL is `https://fluency-app-nine.vercel.app`. Copy the
   Redirect URLs from the old project. If you cannot open it, add
   `https://fluency-app-nine.vercel.app/**`.
2. **Emails:** paste the five texts from [`AUTH_EMAIL_TEMPLATES.md`](AUTH_EMAIL_TEMPLATES.md). If
   you had your own email service (SMTP), set it up again.
3. **Sign In / Providers:** email is on, and "Confirm email" is the same as before.

## Step 5. Move the app, first in a Preview

1. In the new project, make a secret key called `vercel_app`. This one stays.
2. In Vercel, open **Settings**, **Environment Variables**. Change these for **Preview** only.
   [`SUPABASE_KEYS.md`](SUPABASE_KEYS.md), step 2, shows how.

   | Name | New value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | the address that the tool showed: `https://NEW-ID.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the publishable key, `sb_publishable_...` |
   | `SUPABASE_SERVICE_ROLE_KEY` | the secret key `vercel_app` |

3. On a new branch, change **one line**: the address in `lib/curriculum/course-audio-address.mjs`.
   Put the new project ID there. All course clips use this line. Open a pull request.
4. Open the Preview of that pull request with a **test account**. Sign in with the old password.
   Play a word card, a "Listen and say" line and a Week 1 listening. Record a short talk and play it.
5. If all this works, change the same three values for **Production** and merge the pull request.
6. Do the same test on the live site. **Only then** tell your learners. They sign in again with
   their old password.

**To go back:** in Vercel, use **Instant Rollback**, and put the old values back. Work done in the
new project stays there.

## Step 6. On the same day: GitHub

Until you do this, the repo's own tools still name the old project. Learners do not notice, but
these tools must not work on the wrong project. Do not start any of them before this step.

1. Change these GitHub secrets: `LIVE_DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   `SUPABASE_LIVE_ANON_KEY` and `SUPABASE_LIVE_SCHEMA_CHECK_SERVICE_ROLE_KEY`. If a secret is in
   **Secrets** and in **Environments**, change both.
2. In one pull request, change the project ID in these files. They name the live project **on
   purpose**, as a safety lock, so each lock has its own copy. That is why there is no single place.

   | File | What it protects |
   |---|---|
   | `scripts/private-backup/lib/common.mjs` | Your backups, and the live project in a restore. **Change this first.** |
   | `scripts/assert-e2e-supabase-target.mjs` | Tests never run on the live project |
   | `scripts/lib/course-audio/environment.mjs` | Audio is never released by accident |
   | `.github/scripts/apply-live-migration.mjs` | Database updates |
   | `.github/workflows/ci.yml` | The nightly check of the live database |
   | `.github/workflows/course-audio.yml` | Course audio |
   | `.github/workflows/cleanup-review-cards.yml` and `scripts/cleanup-invalid-review-cards.mjs` | Review-card clean-up |
   | `.github/workflows/remove-approved-review-cards.yml` and `scripts/remove-approved-review-cards.mjs` | Removing approved review cards |
   | `scripts/test-production-issue.mjs` | A test of "Problem? Tell us" |
   | `scripts/prepare-review-cards-cleanup-pr117.mjs` and `scripts/recapture-review-schedule-0070.mjs` | Old one-time jobs. No change needed. |
   | `supabase-b1-b2/.env.example` | Only an example |

   Some tests in `tests/` name the project too. CI shows which ones to change.
3. Make a first backup of the new project.

## Step 7. The old project

Keep it for 30 days, in case something is missing. Then delete it: it still has your learners'
data. **Read its ID twice.** If a learner deletes their data in these 30 days, delete it in the
old project too.
