import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CLIP_LEAD_SECONDS, CLIP_TAIL_SECONDS, LISTENING_CLIP_LINES, listeningClipRanges, parseCaptionCues,
} from '../../lib/curriculum/listening-clips.mjs';
import {
  PCM_BYTES_PER_SAMPLE, PCM_SAMPLE_RATE, buildTrackVtt, buildUtterances, parseScript, scheduleTrack,
} from '../../scripts/lib/course-audio/tts.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const { weeks } = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json')).listening;
const languageIds = (week) => week.questions.filter((question) => question.step === 'Language').map((question) => question.id);

/** The captions the course audio script would write, with 0.3 s for each word. */
function captionsFor(week) {
  const utterances = buildUtterances(parseScript(week.script)).map((item) => ({
    ...item, pcm: Buffer.alloc(Math.round(item.words * 0.3 * PCM_SAMPLE_RATE) * PCM_BYTES_PER_SAMPLE),
  }));
  const timing = scheduleTrack(utterances);
  return { cues: timing.cues, vtt: buildTrackVtt(timing) };
}

test('every listening language question has a clip that is one whole sentence of its track', () => {
  assert.equal(weeks.length, 4);
  for (const week of weeks) {
    const ids = languageIds(week);
    assert.equal(ids.length, 2, `Week ${week.week}`);
    const { cues, vtt } = captionsFor(week);
    const ranges = listeningClipRanges(ids, vtt);
    for (const id of ids) {
      const cue = cues.find((item) => item.text.includes(LISTENING_CLIP_LINES[id]));
      assert.ok(cue, `${id} is not in the Week ${week.week} script`);
      assert.ok(ranges[id], `${id} has no clip`);
      assert.ok(Math.abs(ranges[id].start - (cue.start - CLIP_LEAD_SECONDS)) < 0.002, id);
      assert.ok(Math.abs(ranges[id].end - (cue.end + CLIP_TAIL_SECONDS)) < 0.002, id);
      // The clip never reaches the sentence before or after it.
      const at = cues.indexOf(cue);
      if (at > 0) assert.ok(ranges[id].start > cues[at - 1].end, `${id} starts in the sentence before`);
      if (cues[at + 1]) assert.ok(ranges[id].end < cues[at + 1].start, `${id} ends in the next sentence`);
    }
  }
});

test('each clip says the words its question asks about', () => {
  const flat = (text) => text.replace(/[’‘]/g, "'").toLowerCase();
  for (const week of weeks) {
    for (const question of week.questions.filter((item) => item.step === 'Language')) {
      const line = flat(LISTENING_CLIP_LINES[question.id]);
      if (!question.options.length) assert.ok(line.includes(flat(question.key)), question.id);
      const quoted = /"(?:\.{3})?([^"]+?)\.?"/.exec(question.question)[1];
      for (const part of quoted.split(/\s*___ \([^)]*\)\s*/).filter(Boolean)) {
        assert.ok(line.includes(flat(part)), `${question.id}: ${part}`);
      }
    }
  }
});

test('a line that is missing, doubled or unknown gets no clip', () => {
  const cue = (index, text) => `${index}\n00:00:0${index}.000 --> 00:00:0${index}.900\n<v Tom>${text}</v>\n`;
  assert.deepEqual(listeningClipRanges(['L4-X1'], `WEBVTT\n\n${cue(1, 'Hello.')}`), {});
  assert.deepEqual(listeningClipRanges(['L4-X1'], `WEBVTT\n\n${cue(1, "We'll set off in five minutes.")}\n${cue(2, "We'll set off in five minutes.")}`), {});
  assert.deepEqual(listeningClipRanges(['L1-G1', 'constructor'], `WEBVTT\n\n${cue(1, 'Hello.')}`), {});
  assert.deepEqual(parseCaptionCues('not captions'), []);
  assert.deepEqual(parseCaptionCues('1\n00:01:20.1000 --> 00:01:23.700\nHi'), [{ start: 81, end: 83.7, text: 'Hi' }]);
});

test('the lines and the captions address stay on the server', () => {
  const loader = read('lib/curriculum/load-listening-clips.ts');
  assert.match(loader, /import 'server-only';/);
  assert.match(loader, /if \(!trial\?\.captionsUrl/);
  for (const file of ['components/b1b2/WeekInputTask.tsx', 'components/b1b2/ListeningClip.tsx', 'components/b1b2/ListeningTrialPlayer.tsx']) {
    assert.doesNotMatch(read(file), /listening-clips|captionsUrl/, file);
  }
  assert.match(read('src/app/week/[n]/[task]/page.tsx'), /trial=\{trialAudio && \{ \.\.\.trialAudio, captionsUrl: null \}\}/);
});
