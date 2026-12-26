/** The route's plan lines (published weeks), alone, so that browser code can use them. */
import routesJson from './speaking-routes.json' with { type: 'json' };

const routesByWeek = new Map((routesJson.weeks ?? []).map((row) => [row.week, row]));

/** Collect the plan lines (route language frames) for a week. */
export function planLinesForWeek(weekNumber) {
  const route = routesByWeek.get(Number(weekNumber));
  if (!route) return [];
  return (route.route ?? [])
    .flatMap((step) => String(step.language ?? '').split(/·/))
    .map((phrase) => phrase.trim().replace(/[.。]$/, ''))
    .filter((phrase) => phrase.length > 2);
}
