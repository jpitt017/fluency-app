# Private backup of the live app (Windows)

The backup tool only **reads** your live project. It saves one encrypted folder on
your own computer. Never put a backup in the repo, in OneDrive or on any website:
the repo is public.

**Why you need it:** on the Free plan, Supabase makes no backups for you. On Pro it
saves the database every day for 7 days, but **not** the recordings or the report
attachments.

## Install once (about 30 minutes)

1. Install **Node.js 22** from <https://nodejs.org>.
2. Install **PostgreSQL 17** from <https://www.postgresql.org/download/windows/>.
   When it asks what to install, choose only **Command Line Tools**.
3. On the GitHub page of the repo, click **Code**, then **Download ZIP**. Open the ZIP
   and copy the folder `fluency-app-main` to `C:\Users\YOUR-NAME\`.
4. Open **Command Prompt** (not PowerShell) and type:

   ```bat
   cd "%USERPROFILE%\fluency-app-main"
   npm ci
   ```

Save these in your password manager:

- your **database password**. The app itself does not use it. If you do not know it and
  reset it in Supabase, also change the GitHub secret `LIVE_DATABASE_URL`, or the next
  database update will fail.
- your **session pooler host**. In Supabase, click **Connect** and find **Session
  pooler**. Copy only the host. It looks like `aws-0-eu-west-1.pooler.supabase.com`.
  It can begin with `aws-0` or `aws-1`, so copy your own host exactly.

## 1. Make a temporary key

1. In Supabase, open your project. Go to **Settings**, then **API Keys**.
2. Under **Secret keys**, add a new key. Name it exactly `backup_temp`.
3. Copy it. It begins with `sb_secret_`. Paste it only into the backup tool.

This does not change the app's key. Each secret key is separate and has its own name.

## 2. Make a backup (5–10 minutes)

Open **Command Prompt** and type:

```bat
cd "%USERPROFILE%\fluency-app-main"
node scripts/private-backup/backup.mjs
```

1. Paste the host. (Right-click to paste.)
2. Read what it will do. The project ID must be `ebzmkhrssgnzmixfsuso`. Type `YES`.
3. Paste the database password, then the key `backup_temp`. You will see nothing: this
   is normal.
4. Type a passphrase twice. Use at least 16 characters, for example five random words.
   **Save it in your password manager, not next to the backup.** If you lose it, nobody
   can open the backup.
5. Wait for the word **COMPLETE**.

The backup is in `C:\Users\YOUR-NAME\FluencyBackups`. A folder called `NOT-COMPLETE_...`
stopped too early: never use it, and delete it.

## 3. Delete the temporary key

1. Go back to **Settings**, **API Keys**, **Secret keys**.
2. Delete **only** the key called `backup_temp`. Read the name twice: you cannot undo this.
3. Do not touch the key called `default`, and do not turn off the old (legacy) keys. The
   app may use them.
4. Open the app, sign in and play a recording. If it works, the app's key is fine.

## 4. Check a backup

```bat
node scripts/private-backup/check.mjs
```

This opens and decrypts every file, counts the rows again and compares each SHA-256. It
needs no internet. It must say **COMPLETE**. To see the SHA-256 of every file, add `--list`.

## 5. How often, and when to delete

- **During the pilot:** once a week, and before every big change.
- **Second copy:** copy the `backup_...` folder to a USB stick. Keep it in a safe place.
- **After 30 days:** delete old backups, also from the USB stick. Use **Shift + Delete**,
  so that they do not stay in the Recycle Bin. Always keep your newest complete backup.

## 6. "Delete my learning data" and old backups

An old backup still has the data of a learner who deleted it later. If you restore that
backup, **the data comes back**. You must delete it again before anyone uses the app.

When a learner tells you that they have deleted their data, or when you remove an account:

1. In Supabase, open **Authentication**, **Users**. Copy the learner's **User UID**. If you
   are removing the account, copy it first.
2. Type `node scripts/private-backup/deleted.mjs`, then paste the ID.

Your private list, `FluencyBackups\deleted-learners.txt`, has only IDs and dates. Never add
a name or an email. Delete a line when all your backups are newer than its date.

After a restore, the tool compares the old backup with your newest one and with this list.
It shows who deleted their data later. Type `YES`, and it deletes the data again with the
app's own delete code.

## 7. Restore: practice only

`restore-local.mjs` writes **only** to a Supabase test setup on your own computer. It refuses
the live project and every other online project.

**If something is wrong with the live app, do not hurry.** Make a new backup first if you can,
then ask for help. On Pro, Supabase can put back the database. The recordings are only in your
own backup. A tool to restore into a new online project will come in a second step.

To practise, you need Docker Desktop. A practice restore puts real learner data on your
computer **without encryption** until step 4, so do it only on your own computer.

1. Make an empty test setup, outside the repo:

   ```bat
   mkdir "%USERPROFILE%\backup-practice"
   cd "%USERPROFILE%\backup-practice"
   npx supabase init
   npx supabase start
   ```

2. Copy the **secret key** that it shows. Then type:

   ```bat
   cd "%USERPROFILE%\fluency-app-main"
   node scripts/private-backup/restore-local.mjs
   ```

3. Wait for **COMPLETE**. The tool has then compared every row count, file and access rule.
4. Clear the test setup:

   ```bat
   cd "%USERPROFILE%\backup-practice"
   npx supabase stop --no-backup
   ```

## What is not in a backup

- Sign-in sessions and logs. Learners just sign in again with their old password.
- Supabase settings: email texts, web addresses, API keys.
- Vercel and GitHub settings and keys. Keep those in your password manager.
