# Transcription eval audio (task 42 · item 2)

**Never put a learner's recording here.** This repository is public. The
`.gitignore` in this folder keeps every audio file out of git.

The transcription eval (`scripts/transcription-eval/run.mjs`) reads one audio
file per script in [`scripts.mjs`](scripts.mjs) — `S1`, `S2`, `S3`, `S4` — and
transcribes each with every setting in `scripts/transcription-eval/settings.mjs`
(task 46: Whisper turbo, Whisper large-v3, Gemini with and without a strict
verbatim instruction), 3 times each. It reports, for every scripted error,
whether the setting **kept** it, **fixed** it silently, **misheard** it (another
word in its place) or **changed** it, plus the word error rate on the correct
words, time per file and cost. Results: `docs/TASK46_TRANSCRIPTION_COMPARISON.md`.

## Adding your own recordings (James)

1. Read each script in `scripts.mjs` aloud, exactly as written, errors
   included, at a normal speaking pace. Any format Whisper accepts works
   (`.m4a`, `.mp3`, `.wav`, `.webm`, `.ogg`, `.flac`), under 25 MB.
2. Name the files after the script: `S1.m4a`, `S2.m4a`, `S3.m4a`, `S4.m4a`.
3. Upload them to a **draft** GitHub release with the tag
   `transcription-eval-audio` (GitHub → Releases → Draft a new release → choose
   the tag, attach the files, **Save draft** — do not publish). Draft releases
   are visible only to people with write access, so the recordings stay
   private even though the repository is public.
4. Run **Real-model fixture evaluation** from the Actions tab on the branch,
   with `transcription_eval` ticked. The workflow downloads the draft release's
   audio; when there is none, it reads the scripts with a synthetic voice
   (`espeak-ng`, British English) instead and says so in the report.

To run locally with your files in this folder (needs a Groq key, so normally
only in CI): `GROQ_API_KEY=… node scripts/transcription-eval/run.mjs`.
