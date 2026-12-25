import type { OperationalErrorDailyRow } from '@/lib/b1b2/data';

const LABELS: Record<OperationalErrorDailyRow['event_kind'], string> = {
  client_error: 'Client errors',
  server_error: 'Server errors',
  save_failure: 'Failed saves',
  ai_failure: 'AI failures',
};

// The database counts these errors by UTC day, so the day has no time and is not moved.
const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

export default function ErrorMonitoringPanel({
  rows,
  supported,
}: {
  rows: OperationalErrorDailyRow[];
  supported: boolean;
}) {
  if (!supported) {
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6" aria-labelledby="error-monitoring-title">
        <h2 id="error-monitoring-title" className="font-serif text-xl font-semibold">Operational errors</h2>
        <p className="mt-2 text-sm text-stone-700">Error monitoring is not available on this schema or deployment yet.</p>
      </section>
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const todayRows = rows.filter((row) => row.day_utc === today);
  const todayFailures = todayRows.reduce((sum, row) => sum + (row.event_kind === 'save_failure' ? row.event_count : 0), 0);
  const todayTotal = todayRows.reduce((sum, row) => sum + row.event_count, 0);
  const byDay = new Map<string, OperationalErrorDailyRow[]>();
  for (const row of rows) byDay.set(row.day_utc, [...(byDay.get(row.day_utc) ?? []), row]);

  return (
    <section className="space-y-5" aria-labelledby="error-monitoring-title">
      <header className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
        <h2 id="error-monitoring-title" className="font-serif text-2xl font-semibold">Operational errors</h2>
        <p className="mt-2 text-sm leading-6 text-stone-600">
          Daily, privacy-minimised counts from the last 90 days. No learner text, account IDs, recordings, error messages, or secrets are stored.
        </p>
        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          <p className="rounded-lg bg-stone-100 px-3 py-2"><strong>{todayTotal}</strong> errors today (UTC)</p>
          <p className={`rounded-lg px-3 py-2 ${todayFailures > 0 ? 'bg-rose-100 text-rose-900' : 'bg-emerald-50 text-emerald-900'}`} role={todayFailures > 0 ? 'alert' : undefined}>
            <strong>{todayFailures}</strong> failed saves today
          </p>
        </div>
      </header>
      {byDay.size === 0 ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-600">No logged errors in the retention window.</p>
      ) : (
        <div className="space-y-3">
          {[...byDay.entries()].map(([day, entries]) => {
            const total = entries.reduce((sum, row) => sum + row.event_count, 0);
            const saves = entries.reduce((sum, row) => sum + (row.event_kind === 'save_failure' ? row.event_count : 0), 0);
            return (
              <details key={day} className="rounded-xl border border-stone-200 bg-white p-4">
                <summary className="cursor-pointer text-sm font-semibold text-stone-800">
                  {DATE.format(new Date(`${day}T00:00:00Z`))} · {total} total · {saves} failed saves
                </summary>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead><tr className="border-b text-xs uppercase tracking-wide text-stone-500"><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Page</th><th className="py-2 pr-3">Action</th><th className="py-2 text-right">Count</th></tr></thead>
                    <tbody>
                      {entries.map((row) => (
                        <tr key={`${row.event_kind}-${row.page}-${row.action}`} className="border-b last:border-0">
                          <td className="py-2 pr-3">{LABELS[row.event_kind]}</td>
                          <td className="py-2 pr-3 font-mono text-xs">{row.page}</td>
                          <td className="py-2 pr-3">{row.action}</td>
                          <td className="py-2 text-right tabular-nums">{row.event_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
