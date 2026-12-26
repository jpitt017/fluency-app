# English B1 → B2: Independent User — Supabase project

New Supabase project provisioned from `English fluency Course Architecture.pdf`.

| | |
|---|---|
| **Project name** | English Fluency B1-B2 |
| **Project ref** | `ebzmkhrssgnzmixfsuso` |
| **API URL** | `https://ebzmkhrssgnzmixfsuso.supabase.co` |
| **Region** | `eu-west-1` (Ireland) |
| **Plan** | free |
| **Status** | `ACTIVE_HEALTHY` (db, auth, rest, storage) |
| **Created** | 2026-11-19 |

> **Free-tier slot:** the organisation was already at its two-project limit, so the
> near-empty project `jpitt017@gmail.com's Project` (`xuuokyvyokxigoiekxrr`, 2 tables,
> 1 row) was **paused**, not deleted, to make room. Restore it from the dashboard
> whenever you like — but a third active free project requires pausing or upgrading
> another one first.

---

## Two-stage syllabus (November 2026)

The published course is now the 32-week, two-stage *Fluency Studio: B1 to B2*
syllabus. Migration `0019_two_stage_syllabus.sql` adds public, read-only tables:

| Table | Rows | Purpose |
|---|---:|---|
| `syllabus_course` | 1 | Full authored syllabus document (JSONB) |
| `syllabus_stages` | 2 | 16-week stages, entry level, aims, phase notes |
| `syllabus_weeks` | 32 | Theme, main grammar, light/recycled grammar, skills focus |
| `syllabus_checkpoints` | 8 | Checkpoint number, stage, week and assessed tasks |
| `syllabus_skill_ladders` | 36 | Six skill targets across six phases |
| `syllabus_weekly_tasks` | 9 | The weekly task template and requirement levels |

It also upserts two stage courses (`b2-preparation-weeks-1-16`,
`b2-consolidation-weeks-17-32`), 32 week modules and eight checkpoints into the
core curriculum tables, so learner-state joins see the new structure. All six
`syllabus_*` tables are readable by `anon` and `authenticated`; only migrations
write to them. The older `english-b1-b2` course is left in place for historical
learner rows and is not used by the curriculum routes.

Migration `0020_weeks_1_4_and_assessments.sql` adds `syllabus_week_details`
(4 payloads with the full grammar, speaking, listening, reading and writing content), `syllabus_assessments` (4 specs:
writing, speaking, placement and checkpoint 1), `syllabus_vocab_items` (80
items), `syllabus_grammar_items` (120 items), `syllabus_input_items` (80 listening
and reading questions) and `syllabus_checkpoint_items` (20 scored + 4 reserves), all with the same public read policy. Regenerate it with `npm run build:details-seed` after
editing `content/curriculum/weeks-01-04-details.json` or `assessments.json`, but only
for a new local database: `0020` is applied on the live project, so it is frozen. The app
reads the JSON files, so a text change goes live with the next deployment.

Migration `0021_lock_answer_tables.sql` locks answer-bearing tables
(`syllabus_*` item/detail/assessment tables and `placement_questions`) behind a
security-definer `is_staff()` role check and exposes safe views
(`*_safe`) with keys, accepted answers, reasons, models and `answer_index`
removed. Placement scoring uses a service-role answer-key lookup; the browser
only receives the safe view. `syllabus_vocab_items` stays public.

Edit `content/curriculum/two-stage-syllabus.json`, then run
`npm run validate:syllabus`. A text change needs no migration on the live project.
See [`docs/CONTENT_PIPELINE.md`](../docs/CONTENT_PIPELINE.md).

## What is in it

The original architecture content below (eight modules, 64 lessons and
practice items) is retained for learner-history compatibility; the curriculum
UI now reads the two-stage syllabus JSON files described above.

> **Old: not used by the app.** This is true for the 64 lessons, their blocks, practice
> items, inputs and tasks. Two parts are still in use: Review uses `vocab_decks`,
> `vocab_items` and `vocab_cards`, and some learner tables below still hold learner data.

A complete, queryable implementation of the course architecture: eight modules,
64 lessons, a five-block daily flow, 640 practice items, 84 curated vocabulary
items with spaced repetition, 16 listening/reading inputs, 24 speaking tasks,
8 writing tasks with guided workflows, 4 checkpoints and 5 badges.

| Table | Rows | Purpose |
|---|---:|---|
| `courses` | 1 | Course metadata, daily flow, skill balance |
| `modules` | 8 | Module map, grammar focus, vocabulary topic |
| `lessons` | 64 | Objective, can-do statement, primary skill, XP |
| `lesson_blocks` | 320 | The 5 daily blocks (warm-up → feedback) per lesson |
| `practice_items` | 640 | 10 interactive items per lesson (2 grammar + 8 vocabulary) |
| `content_inputs` | 16 | Listening transcript or reading text + questions |
| `speaking_tasks` | 24 | 3 per module: prompt card, role-play, shadowing |
| `writing_tasks` | 8 | One per module, with the 5-step writing workflow |
| `vocab_decks` / `vocab_items` | 8 / 84 | Topic decks, 8-item window per lesson |
| `lesson_vocab` | 512 | Lesson ↔ vocabulary mapping |
| `checkpoints` | 4 | B1 consolidation, mid-course, B2 readiness, final |
| `badges` | 5 | From the architecture's badge list |

Learner-side tables: `profiles`, `enrollments`, `lesson_progress`,
`practice_attempts`, `vocab_cards`, `vocab_reviews`, `speaking_attempts`,
`writing_submissions`, `checkpoint_attempts`, `xp_events`, `skill_levels`,
`user_badges`, `weekly_reports`, `daily_sessions`.

Storage: private bucket **`speaking-recordings`**, 25 MB limit, audio MIME types
only, objects scoped to `<user-id>/…`.

---

## Design decisions worth knowing

**All tables live in `public`.** The Supabase REST API exposes `public` by default,
so `supabase-js` can reach every table without changing API settings. Curriculum
tables are read-only for clients (`select` policies only); authored content is
written by migrations, never by the app.

**RLS is the security boundary.** These lines describe the first tables. Later
migrations add their own rules, and `0021` locks the answer tables.
- `anon` reads `courses`, `modules`, `badges` only — enough for a landing page.
- `authenticated` reads the full curriculum (answers included, for instant feedback).
- Every learner table is `user_id = auth.uid()` for select/insert/update/delete.
- `xp_events`, `skill_levels`, `user_badges`, `profiles` are read-only to clients;
  scores are written by triggers and definer-scoped RPCs, so XP cannot be minted
  or edited from the browser.

**XP, bands and streaks are server-side.** `award_xp()` is revoked from `anon` and
`authenticated` and is only called from triggers and definer functions
(`review_vocab_card`, `evaluate_badges`). Bands follow the architecture ladder:

| Band | XP |
|---|---|
| `B1_low` | 0–599 |
| `B1_mid` | 600–1399 |
| `B1_high` | 1400–2399 |
| `B1_plus` | 2400–3599 |
| `B2_entry` | 3600–4999 |
| `B2_developing` | 5000–6799 |
| `B2_solid` | 6800+ |

XP sources: lesson 20, speaking 40, writing 45, vocabulary review 1–3,
7-day streak 50, checkpoint 150, badge 50–100.

**Spaced repetition** follows the architecture's 1 / 3 / 7 / 14 / 30 (then 60)
day ladder. `review_vocab_card(card_id, grade)` accepts `again | hard | good | easy`:
`good` climbs one rung, `easy` climbs two, `hard` asks again tomorrow, `again`
resets to one day and lowers the ease factor.

**Lesson practice items are protected (old: not used by the app).** Re-seeding rebuilds lessons, blocks and
items, but a lesson that already has `practice_attempts` keeps its items, so
re-running the seed never orphans learner history.

---

## Client usage

> **Old: not used by the app.** This example uses the old lessons. The app does not call
> `get_learner_dashboard`, `ensure_vocab_cards`, `review_vocab_card`, `record_activity`,
> `build_weekly_report` or the `import_*` functions. It still calls `get_due_cards` and
> `evaluate_badges`.

```ts
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.SUPABASE_B1B2_URL!,
  process.env.SUPABASE_B1B2_PUBLISHABLE_KEY!,
  { auth: { persistSession: true } }
)

// Today: next lesson + due cards + XP in one round trip
const { data: dashboard } = await supabase.rpc('get_learner_dashboard')

// Vocabulary warm-up
await supabase.rpc('ensure_vocab_cards')            // create cards for new decks
const { data: due } = await supabase.rpc('get_due_cards', { p_limit: 10 })
await supabase.rpc('review_vocab_card', { p_card_id: due![0].card_id, p_grade: 'good' })

// A lesson: five blocks, ten items, one output
const { data: lesson } = await supabase
  .from('lessons')
  .select('*, lesson_blocks(*), practice_items(*), lesson_vocab(vocab_items(*))')
  .eq('lesson_number', 1)
  .single()

// Finishing a lesson awards XP, advances the enrollment and touches the streak
await supabase.from('lesson_progress').upsert({
  user_id: (await supabase.auth.getUser()).data.user!.id,
  lesson_id: lesson!.id,
  status: 'completed',
  blocks_completed: 5,
  completed_at: new Date().toISOString(),
})
```

### RPCs

| Function | Purpose |
|---|---|
| `get_learner_dashboard()` | Profile, band, streak, skills, due cards, next lesson, badges |
| `ensure_vocab_cards(p_course_id?)` | Create SRS cards for course vocabulary, returns count created |
| `get_due_cards(p_limit)` | Due cards joined with their vocabulary item and deck |
| `review_vocab_card(p_card_id, p_grade)` | Grade a card; returns next interval, due date and XP |
| `record_activity(p_user, p_day?)` | Streak bookkeeping for the signed-in user |
| `evaluate_badges()` | Award any badges whose criteria are now met |
| `build_weekly_report(p_week_start?)` | Snapshot hours, words, recordings, weakest skill |
| `import_course / import_modules / import_assessments` | Server-only content importer |

Storage upload (audio): the supported weekly speaking workflow sends the audio
from the browser to `/api/week/speaking/capture`. The server reserves a fresh
take key and uploads without overwriting; issue-report audio is likewise saved
through `/api/issues` under a fresh report key. Both schema versions allocate
IDs from persistent non-cycling database sequences in disjoint UUIDv8
namespaces; on 0080 this temporarily consumes the existing ownerless AI-log
identity. See the rollout notes for its preflight, cleanup and recovery
requirements. Do not add browser-to-Storage recording uploads or reuse keys.
After the 0081 contract fence is enabled, direct,
signed, resumable and S3 writes to the learner audio/attachment buckets are no
longer supported. Older `speaking_attempts.audio_path` entries remain available
for playback; the speaking lab's transcription/evaluation routes do not save an
additional Storage object.

---

## Working with the content

Authored content lives in `content/curriculum/` as JSON — the single source of
truth. The app reads it through the loaders in `lib/curriculum/content/`.

To change the live database, use only the **Apply reviewed migration** workflow. Never
run a migration on the live project by hand. See
[`docs/CONTENT_PIPELINE.md`](../docs/CONTENT_PIPELINE.md) §3.1.

> **Old: not used by the app.** The list below is the first import. `course.json`, the
> `modules-*.json` files, `0005_seed_curriculum.sql` and `build-seed-sql.mjs` are no longer
> in this repo.

```
content/curriculum/
  course.json            course metadata, 4 checkpoints, 5 badges
  modules-01-02.json     modules 1–2 (grammar, vocab, inputs, tasks, lessons)
  modules-03-04.json
  modules-05-06.json
  modules-07-08.json
migrations/
  0001_schema.sql            enums, curriculum tables
  0002_learner_state.sql     learner tables, SRS, storage bucket
  0003_rls.sql               functions, triggers, RLS, storage policies
  0004_import_functions.sql  idempotent content importer
  0005_seed_curriculum.sql   GENERATED — full seed
scripts/build-seed-sql.mjs   regenerates 0005 from the JSON
```

Generate TypeScript types for the app:

```bash
npx supabase gen types typescript --project-id ebzmkhrssgnzmixfsuso > types/b1b2-database.ts
```

---

## Environment variables

Local values are in `supabase-b1-b2/.env.local` (git-ignored). Committed example:
`.env.example`.

| Variable | Where it is used |
|---|---|
| `SUPABASE_B1B2_URL` | Browser + server client |
| `SUPABASE_B1B2_PUBLISHABLE_KEY` | Browser client |
| `SUPABASE_B1B2_SERVICE_ROLE_KEY` | Server-only admin/seeding — a secret key from Settings → API Keys |
| `SUPABASE_B1B2_DB_URL` | Direct Postgres connection (contains the DB password). Never use it to run a migration on the live project |

The DB password was generated at creation. If it is ever exposed, reset it in
**Project Settings → Database** and update `SUPABASE_B1B2_DB_URL`.

---

## Not done yet

> **Old: not used by the app.** These notes are about the old lessons. The app now has
> recorded audio for the weekly course and AI feedback for speaking and writing.

1. **Audio assets.** Listening inputs ship with transcripts and questions, not
   produced audio. `content_inputs` has `duration_seconds` and an `accent` field
   ready for either TTS generation or recorded files.
2. **AI feedback endpoints** for speaking/writing scoring. The schema already
   stores the five-criterion rubrics, `overall`, strengths, improvements and an
   `ai_model` field; only the server route is missing.
3. **Checkpoint runner.** The four `checkpoints` are seeded and linked to their
   module, but the lesson pages lead to the module's last lesson; a dedicated
   checkpoint screen (quiz + recording + writing, scored into
   `checkpoint_attempts`) is still to build.

---

## App wiring (done)

The week and checkpoint texts come from the JSON files in this repo. The app uses this
project for learner data, Review cards and the addresses of released audio.

> **Old: not used by the app.** The table below describes the old lesson pages. Now
> `/curriculum` is for teachers and admins only and reads the JSON files, and
> `/curriculum/lessons/:n` does not exist.

| App surface | Reads / writes |
|---|---|
| `/curriculum` | `get_curriculum_outline()` — modules, 64 lessons, per-skill completion, due cards, checkpoints |
| `/curriculum/lessons/:n` | `get_lesson(n)` — lesson, module, 5 blocks, practice items, input, speaking/writing task, progress |
| Warm-up block | `ensure_vocab_cards()` → `get_due_cards(8)` → `review_vocab_card(card, grade)` |
| Output block | `storage('speaking-recordings')` + `speaking_attempts`; `writing_submissions` |
| Feedback block | `POST /api/curriculum/progress` → `lesson_progress` (XP via `lesson_progress_reward`) |
| `/api/progress` | same table, addressed by lesson number |

Aliases: `lib/b1b2/{types,data}.ts`, `components/b1b2/*`, `utils/supabase/server.ts`.
The repo's `@/*` path alias points at the repo **root**, not `src/`.

### Environment variables the app needs

Set these in `.env.local` and in Vercel (Preview + Production):

```
NEXT_PUBLIC_SUPABASE_URL=https://ebzmkhrssgnzmixfsuso.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...   # server only; never in a NEXT_PUBLIC_ setting
```

### Legacy URLs

> **Old: not used by the app.** These redirects no longer exist.

Old 32-session links were permanent redirects:

- `/curriculum/modules/:m/lessons/:l` → `/curriculum/lessons/(m−1)·8 + (l−1)·2 + 1`
- `/lessons/:sessionId` and `/sessions/:n` → `/curriculum/lessons/2n − 1`

Session `l` covered two new lessons (`2l−1` and `2l`), so the redirect lands on
the first of the pair.
