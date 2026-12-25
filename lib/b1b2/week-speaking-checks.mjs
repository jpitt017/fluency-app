/**
 * What happens to a weekly speaking check that gave the learner no feedback.
 *
 * Both rules use the database exactly as it is (0080), with no migration:
 * `finish_week_speaking_check('cancelled')` gives the weekly check back, and
 * the server's own client may then correct one row. Every step here is safe to
 * lose half-way: the learner may miss a give-back, but is never blocked and
 * never gets a free check or a free try twice.
 *
 * The daily allowance is not given back here. That needs migration 0112.
 */

/** The provider would not read this file: asking again gives the same answer. */
const FILE_REFUSED = new Set([400, 413, 415, 422]);

/**
 * Is this failure ours or the AI's? Anything the learner did not cause is:
 * a provider error, a timeout, a broken answer. The one exception is a file
 * that the provider refuses, because that is how a learner could cause errors
 * on purpose. A broken answer also arrives as a 400, with its own code.
 */
export function isAiFailure(error) {
  const status = error?.status ?? error?.cause?.status;
  if (!FILE_REFUSED.has(status)) return true;
  const code = error?.error?.error?.code ?? error?.error?.code ?? '';
  return code === 'json_validate_failed' || /failed to validate json|json_validate_failed/i.test(String(error?.message ?? ''));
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
 * The AI failed. Give the weekly check back, once for each recording.
 *
 * The check row still ends as `failed`: that row is what says "already given
 * back once" next time, and what lets the learner record the next try without
 * checking this one again.
 */
export async function finishAfterAiFailure(admin, { userId, checkId, takeId }) {
  const earlier = await admin.from('week_speaking_checks').select('id')
    .eq('take_id', takeId).eq('user_id', userId).eq('status', 'failed').limit(1);
  // If we cannot tell, the check counts: never a second free one.
  if (earlier.error || !earlier.data || earlier.data.length > 0) {
    await finish(admin, { userId, checkId }, 'failed');
    return false;
  }
  if (!await finish(admin, { userId, checkId }, 'cancelled')) return false;
  const marked = await admin.from('week_speaking_checks').update({ status: 'failed' })
    .eq('id', checkId).eq('user_id', userId).eq('status', 'cancelled');
  if (marked.error) console.error('[week-speaking] failed check was not marked:', marked.error);
  return true;
}

/** Which counter an upload of this kind moved up. */
const COUNTERS = { first: 'first_versions', retry: 'retry_count' };

/**
 * We heard no speech, or under two seconds. The check comes back, and the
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
