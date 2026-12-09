# Weeks 1–4 audio: what is in the bucket

Checked 2026-12-09 against the live Supabase project **English Fluency B1-B2**
(`ebzmkhrssgnzmixfsuso`): `storage.objects` for the `course-audio` and
`course-audio-review` buckets, the `listening_audio_trials` rows, and the
`speaking.audioUrl` / `speaking.shadowingChunks[].audioUrl` fields of
`syllabus_week_details_safe`.

## Result: nothing is missing

**0 of the 24 expected objects are missing.** Every Week 1–4 speaking clip,
listening track and caption file already exists. B4 has nothing to generate for
the pilot weeks.

### Speaking (16 clips, `course-audio`)

| Week | Model | Shadowing 1 | Shadowing 2 | Shadowing 3 |
| ---- | ----- | ----------- | ----------- | ----------- |
| 1 | `speaking-week-1-model.mp3` (894 KB) | 57 KB | 54 KB | 62 KB |
| 2 | `speaking-week-2-model.mp3` (618 KB) | 55 KB | 52 KB | 63 KB |
| 3 | `speaking-week-3-model.mp3` (831 KB) | 54 KB | 51 KB | 54 KB |
| 4 | `speaking-week-4-model.mp3` (686 KB) | 53 KB | 50 KB | 47 KB |

All under `weeks-01-04/ai-trial/`. The same 16 objects are mirrored in the
private `course-audio-review` bucket.

### Listening (4 tracks + 4 caption files)

`weeks-01-04/ai-trial/week-{1,2,3,4}-listening.mp3` (1.4–1.6 MB) and
`week-{1,2,3,4}-listening.vtt` (2.2–3.0 KB). All four `listening_audio_trials`
rows are `released = true` and point at the public `course-audio` URLs, so the
listening player already plays the recorded file with captions.

### The recorded model answer was not reaching the player

The files were there, but the page could not find them:

- The live week content already carries the model URL
  (`speaking.audioUrl` = `…/weeks-01-04/ai-trial/speaking-week-N-model.mp3`) and
  the three shadowing chunk URLs for each week.
- The safe projection that publishes week content to learners dropped
  `speaking.audioUrl`, and `loadWeekSpeakingSupport` read the model URL only from
  the bundled curriculum JSON, which has no audio URLs at all. So the model
  player had nothing to play and fell back to the browser voice.
- Shadowing was unaffected: the projection keeps `shadowingChunks[].audioUrl`.

Fixed in this change: the projection now passes the recorded model URL, the
learner week carries it, and `loadWeekSpeakingSupport` prefers the published URL
with the bundled copy as fallback. The player is recorded-file-only, so the
model answer now plays the same British recording on every device.

## Browser voice

No clip in this report is ever replaced by the device voice; see
[`LEARNER_AUDIO_POLICY.md`](./LEARNER_AUDIO_POLICY.md) for every site and what the
learner sees when a file is missing.

## Still genuinely outstanding (not a bucket gap)

The existing content report lists `W1-natural-audio` … `W4-natural-audio` as
pending B4. Those are the human studio recordings that will replace the
`ai-trial` files; the current AI-trial clips are complete and playable.

## How this was checked

```sql
select bucket_id, name, (metadata->>'size') as size
from storage.objects
where bucket_id in ('course-audio','course-audio-review')
order by bucket_id, name;

select week, audio_url, captions_url, source, released from listening_audio_trials;

select week_number,
       payload->'speaking'->>'audioUrl' as speaking_audio_url,
       jsonb_array_length(payload->'speaking'->'shadowingChunks') as chunks
from syllabus_week_details_safe
where week_number between 1 and 4;
```

The expected names come from `scripts/lib/course-audio/speaking-trial.mjs`
(`speakingClipKey`) and `scripts/lib/course-audio/delete-guard.mjs`
(`TRIAL_PREFIX`, listening keys).
