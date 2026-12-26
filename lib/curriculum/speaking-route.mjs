/**
 * The per-week speaking route shown on the Part 2 planning card (task 20):
 * a clearer prompt, the numbered "what to say + the language for that step"
 * route, and the after-recording checklist the learner also uses for the
 * self-check before the AI feedback.
 *
 * This runs in the browser, so it reads the list of published weeks that
 * scripts/build-browser-content.mjs writes. In a draft week the card falls back
 * to the generic goal/structure lines, for teachers too, and `check:week-content`
 * reports a missing route so a week cannot be marked ready without one.
 */
import routesJson from './speaking-routes.json' with { type: 'json' };

const routesByWeek = new Map((routesJson.weeks ?? []).map((row) => [row.week, row]));

/** The authored route for a week, or null while the week is still draft. */
export function speakingRouteForWeek(weekNumber) {
  const week = Number(weekNumber);
  if (!Number.isInteger(week)) return null;
  return routesByWeek.get(week) ?? null;
}
