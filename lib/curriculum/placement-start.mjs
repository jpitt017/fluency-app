import { highestReadyWeek, isLearnerVisibleWeek } from './week-content-status.mjs';

/** Week suggested by the placement band before pilot-readiness safety is applied. */
export function recommendedPlacementWeek(placement) {
  if (placement === 'stage2' || placement === 'Stage 2') return 17;
  // Foundation learners and Stage 1 learners both begin with the open course.
  return 1;
}

/**
 * A learner may only be sent to a ready recommendation. Until then, start at
 * Week 1. The maximum ready week comes from the readiness manifest rather than
 * a pilot-specific numeric cutoff; visible-but-not-ready content is not enough
 * to justify a placement jump.
 */
export function placementStartWeek(placement, { readyWeeks, isVisible = isLearnerVisibleWeek } = {}) {
  const recommended = recommendedPlacementWeek(placement);
  const highestReady = highestReadyWeek(readyWeeks);
  if (highestReady < recommended || !isVisible(recommended)) return 1;
  return recommended;
}

/** Match the database progression rule using only learner-visible weeks. */
export function currentWeekFromSubmissions(outputRows = [], inputRows = [], maxWeek = 32) {
  const outputs = new Map();
  for (const row of outputRows) {
    if (!Number.isInteger(row?.week_number)) continue;
    const skills = outputs.get(row.week_number) ?? new Set();
    skills.add(row.skill);
    outputs.set(row.week_number, skills);
  }
  const inputs = new Set(inputRows
    .filter((row) => Number.isInteger(row?.week_number) && ['reading', 'listening'].includes(row.skill))
    .map((row) => row.week_number));

  let week = 1;
  while (week <= maxWeek) {
    const skills = outputs.get(week);
    if (!skills?.has('speaking') || !skills.has('writing') || !inputs.has(week)) break;
    week += 1;
  }
  return Math.min(week, maxWeek);
}
