/**
 * What happens to a weekly speaking check that gave the learner no feedback.
 *
 * One rule: only a check that gave feedback counts. When the AI fails, however
 * often, the weekly check comes back. The daily AI allowance is still charged
 * each time, and that is what protects us against high costs.
 *
 * Everything here uses the database exactly as it is (0080), with no migration:
 * `finish_week_speaking_check('cancelled')` gives the weekly check back, and
 * the server's own client may then correct one row. Every step is safe to lose
 * half-way: `giveBackLostChecks` puts the number right before the next check.
 */

/** What the transcriber says about a file it cannot open. */
const UNREADABLE_FILE = /valid media file|could not process file|audio file is too short|invalid file format|file is empty/i;

/**
 * The transcriber cannot open this recording, so asking again gives the same
 * answer. The learner has to record again. Use it only for a transcription
 * error: a 413 from the text model says nothing about the recording.
 */
export function isUnreadableRecording(error) {
  const status = error?.status ?? error?.cause?.status;
  if (status === 413 || status === 415) return true;
  if (status !== 400 && status !== 422) return false;
  return UNREADABLE_FILE.test([error?.message, error?.error?.error?.message, error?.error?.message].filter(Boolean).join(' '));
}

/** Longer than the 30 minutes after which the database drops a stopped check. */
const STOPPED_AFTER_MS = 31 * 60_000;

/** One check for each recording made before 0080: those have their own file names. */
function olderRecordings(attempts) {
  return attempts.flatMap((row) => [row.first_recording_path, row.second_recording_path])
    .filter((path) => path && !/\/recording-[^/]+$/.test(path)).length;
}

/**
 * How many weekly checks the learner has really used. Never more than the
 * database says, so this can only help the learner.
 */
export function weeklyChecksUsed({ flow, checks, attempts }, now = Date.now()) {
  const used = Number(flow?.checks_used ?? 0);
  const running = flow?.active_check_id && !(now - Date.parse(flow.active_since ?? '') > STOPPED_AFTER_MS);
  const counted = checks.filter((row) => row.status === 'succeeded' || (running && row.id === flow.active_check_id)).length;
  return Math.min(used, counted + olderRecordings(attempts));
}

/**
 * The learner seems to have no checks left. Take off the ones that gave no
 * feedback: earlier AI failures, and a check that stopped half-way. Only the
 * number that was just read is changed, so another tab is never overwritten.
 * If anything here fails, nothing changes and the database decides as before.
 */
export async function giveBackLostChecks(admin, { userId, weekNumber }) {
  try {
    const mine = (query) => query.eq('user_id', userId).eq('week_number', weekNumber);
    const flow = await mine(admin.from('week_speaking_flows').select('checks_used,active_check_id,active_since')).maybeSingle();
    if (flow.error || !(flow.data?.checks_used >= 5)) return;
    const [checks, attempts] = await Promise.all([
      mine(admin.from('week_speaking_checks').select('id,status')),
      mine(admin.from('week_speaking_attempts').select('first_recording_path,second_recording_path')),
    ]);
    if (checks.error || attempts.error || !checks.data || !attempts.data) return;
    const used = weeklyChecksUsed({ flow: flow.data, checks: checks.data, attempts: attempts.data });
    if (used >= flow.data.checks_used) return;
    const changed = await mine(admin.from('week_speaking_flows').update({ checks_used: used })).eq('checks_used', flow.data.checks_used);
    if (changed.error) console.error('[week-speaking] lost checks were not given back:', changed.error);
  } catch (error) {
    console.error('[week-speaking] lost checks were not given back:', error);
  }
}

async function finish(admin, { userId, checkId }, status) {
  const result = await admin.rpc('finish_week_speaking_check', {
    p_user_id: userId, p_check_id: checkId, p_status: status, p_transcript: null, p_feedback: null,
  });
  if (!result.error && result.data === true) return true;
  console.error('[week-speaking] check finalisation failed:', result.error);
  return false;
}

/**
 * The AI failed, so the weekly check comes back, every time.
 *
 * The check row still ends as `failed`: that row lets the learner record the
 * next try without checking this one again.
 */
export async function finishAfterAiFailure(admin, { userId, checkId }) {
  if (!await finish(admin, { userId, checkId }, 'cancelled')) return false;
  const marked = await admin.from('week_speaking_checks').update({ status: 'failed' })
    .eq('id', checkId).eq('user_id', userId).eq('status', 'cancelled');
  if (marked.error) console.error('[week-speaking] failed check was not marked:', marked.error);
  return true;
}

/** Which counter an upload of this kind moved up. */
const COUNTERS = { first: 'first_versions', retry: 'retry_count' };

/**
 * We heard no speech, or under two seconds, or the file could not be opened.
 * The check comes back, and the
 * recording is set aside so that it cannot stand in the way: the database lets
 * the learner record a new try only when no unchecked try is waiting.
 *
 * It does not count as a try either. The recording moves out of `ready` only
 * once, and only that one move takes one try off, so two tabs cannot take off
 * two. If the second step is lost, the learner can still record: the short
 * recording has then simply counted.
 */
export async function finishUnheard(admin, { userId, checkId, takeId, weekNumber, kind }) {
  if (!await finish(admin, { userId, checkId }, 'cancelled')) return false;
  const counter = COUNTERS[kind];
  if (!counter) return false;
  const aside = await admin.from('week_speaking_takes').update({ status: 'abandoned', feedback: { notHeard: true } })
    .eq('id', takeId).eq('user_id', userId).eq('kind', kind).eq('status', 'ready').select('id');
  if (aside.error || aside.data?.length !== 1) {
    if (aside.error) console.error('[week-speaking] unheard recording was not set aside:', aside.error);
    return false;
  }
  // Another tab may save a recording at the same moment, so only change the
  // number that was just read, and read it again if it moved.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const flow = await admin.from('week_speaking_flows').select(counter)
      .eq('user_id', userId).eq('week_number', weekNumber).maybeSingle();
    const used = Number(flow.data?.[counter]);
    if (flow.error || !(used > 0)) break;
    const changed = await admin.from('week_speaking_flows').update({ [counter]: used - 1 })
      .eq('user_id', userId).eq('week_number', weekNumber).eq(counter, used).select('week_number');
    if (changed.error) break;
    if (changed.data?.length === 1) return true;
  }
  console.error('[week-speaking] unheard recording still counts as a try.');
  return false;
}

/**
 * A recording we did not hear is not one of the learner's tries, so the page
 * leaves it out. A try that was left behind after a failed check stays.
 */
export function isUnheardTake(take) {
  return take.status === 'abandoned' && take.feedback?.notHeard === true;
}
