/**
 * The per-week speaking route shown on the Part 2 planning card (task 20):
 * a clearer prompt, the numbered "what to say + the language for that step"
 * route, and the after-recording checklist the learner also uses for the
 * self-check before the AI feedback.
 *
 * Weeks 5–32 have no route yet (their content is still draft); the card falls
 * back to the generic goal/structure lines, and `check:week-content` reports
 * the missing route so later weeks cannot be marked ready without one.
 */
import routesJson from '../../supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json' with { type: 'json' };

const routesByWeek = new Map((routesJson.weeks ?? []).map((row) => [row.week, row]));

/** The authored route for a week, or null while the week is still draft. */
export function speakingRouteForWeek(weekNumber) {
  const week = Number(weekNumber);
  if (!Number.isInteger(week)) return null;
  return routesByWeek.get(week) ?? null;
}
