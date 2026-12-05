import Link from 'next/link';
import SpeakingRecording from '@/components/b1b2/SpeakingRecording';
import { createServerSupabase } from '@/utils/supabase/server';
import { loadPortfolio, type SavedRecording, type SavedWriting } from '@/lib/curriculum/work-storage';

export const dynamic = 'force-dynamic';

interface AreaMark {
  score: number;
  strength?: string;
  improvement?: string;
}

function areaBadgeList(
  entries: Array<{ key: string; label: string; ai?: AreaMark | null }>,
  teacherMarks?: Record<string, number> | null,
) {
  return entries
    .map((entry) => {
      const t = teacherMarks?.[entry.key];
      const val = typeof t === 'number' ? t : entry.ai?.score;
      if (typeof val !== 'number') return null;
      return { label: entry.label, val };
    })
    .filter((item): item is { label: string; val: number } => Boolean(item));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function weekLabel(weekNumber: number | null, source: string | null) {
  if (weekNumber) return `Week ${weekNumber}`;
  if (source === 'labs') return 'Practice';
  return 'Practice';
}

function SpeakingCard({ item }: { item: SavedRecording }) {
  const feedback = asRecord(item.feedback);
  const areas = asRecord(feedback.areas);
  const badges = areaBadgeList(
    [
      { key: 'grammar_and_vocabulary', label: 'Grammar & vocab', ai: areas.grammar_and_vocabulary as AreaMark | null },
      { key: 'discourse_management', label: 'Discourse', ai: areas.discourse_management as AreaMark | null },
      { key: 'pronunciation', label: 'Pronunciation', ai: areas.pronunciation as AreaMark | null },
      { key: 'interactive_communication', label: 'Interaction', ai: areas.interactive_communication as AreaMark | null },
    ],
    asRecord(feedback.teacherAreaMarks) as Record<string, number> | null,
  );
  const summary = text(feedback.summary);
  const improved = text(feedback.improvedResponse);
  return (
    <article className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-indigo-700">
          {weekLabel(item.weekNumber, item.source)}
          <span className="ml-2 font-normal text-stone-500">
            {new Date(item.createdAt).toLocaleString()}
          </span>
        </span>
        {badges.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {badges.map((b) => (
              <span
                key={b.label}
                className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800"
              >
                {b.label}: {b.val}/5
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Private: the route re-checks ownership (or staff status) before signing. */}
      {item.recordingUrl && <SpeakingRecording recordingUrl={item.recordingUrl} />}

      {item.transcript && (
        <p className="rounded-xl bg-stone-50 p-3 text-sm italic text-stone-700">
          &ldquo;{item.transcript}&rdquo;
        </p>
      )}

      {summary && <p className="text-xs leading-5 text-stone-600">{summary}</p>}

      {improved && (
        <div className="rounded-lg border-l-4 border-indigo-400 bg-indigo-50/40 p-3 text-xs leading-5 text-stone-700">
          <strong className="block text-indigo-900">Your answer, improved</strong>
          {improved}
        </div>
      )}
    </article>
  );
}

function WritingCard({ item }: { item: SavedWriting }) {
  const feedback = asRecord(item.feedback);
  const areas = asRecord(feedback.areas);
  const badges = areaBadgeList(
    [
      { key: 'content', label: 'Content', ai: areas.content as AreaMark | null },
      { key: 'communicative_achievement', label: 'Communicative', ai: areas.communicative_achievement as AreaMark | null },
      { key: 'organisation', label: 'Organisation', ai: areas.organisation as AreaMark | null },
      { key: 'language', label: 'Language', ai: areas.language as AreaMark | null },
    ],
    asRecord(feedback.teacherAreaMarks) as Record<string, number> | null,
  );
  const summary = text(feedback.summary);
  const corrected = text(feedback.corrected) ?? text(feedback.upgrade);
  return (
    <article className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-indigo-700">
          {weekLabel(item.weekNumber, item.source)}
          <span className="ml-2 font-normal text-stone-500">
            {new Date(item.createdAt).toLocaleString()}
            {item.wordCount ? ` · ${item.wordCount} words` : ''}
          </span>
        </span>
        {badges.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {badges.map((b) => (
              <span
                key={b.label}
                className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800"
              >
                {b.label}: {b.val}/5
              </span>
            ))}
          </div>
        )}
      </div>

      <p className="whitespace-pre-line rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-800">
        {item.body}
      </p>

      {summary && <p className="text-xs leading-5 text-stone-600">{summary}</p>}

      {corrected && (
        <div className="rounded-lg border-l-4 border-emerald-500 bg-emerald-50/40 p-3 text-xs leading-5 text-stone-700">
          <strong className="block text-emerald-900">A better way to say it</strong>
          {corrected}
        </div>
      )}
    </article>
  );
}

export default async function PortfolioPage() {
  const supabase = await createServerSupabase();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;

  if (!supabase || !user) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-8 shadow-xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
            My work
          </span>
          <h1 className="mt-2 text-2xl font-bold text-stone-900">
            Sign in to view your saved speaking &amp; writing work
          </h1>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            Listen to recordings and read feedback on your work.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/login?next=/portfolio"
              className="rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800"
            >
              Sign in →
            </Link>
            <Link
              href="/labs"
              className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100"
            >
              Open Practice
            </Link>
          </div>
        </div>
      </main>
    );
  }

  // Every submitted writing and every kept recording, from all weeks and Labs,
  // read only through the learner's own rows (RLS) — recordings stay private.
  const { writing, recordings } = await loadPortfolio(supabase, user.id, 100);

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">Your work</p>
          <h1 className="mt-1 font-serif text-3xl font-bold tracking-tight text-stone-900">
            My work
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-stone-600">
            Every speaking recording and every piece of writing you have saved, from all weeks and
            from Practice. Only you and your teacher can see them.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/labs"
            className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
          >
            Open Practice
          </Link>
          <Link
            href="/dashboard"
            className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            Back to dashboard
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4" data-testid="portfolio-speaking">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-bold text-stone-900">
              Speaking ({recordings.length})
            </h2>
          </div>

          {recordings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-500">
              No speaking yet. Try a speaking task in Practice.
            </div>
          ) : (
            recordings.map((item) => (
              <SpeakingCard key={`${item.kind}-${item.recordingUrl}-${item.createdAt}`} item={item} />
            ))
          )}
        </section>

        <section className="space-y-4" data-testid="portfolio-writing">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-bold text-stone-900">
              Writing ({writing.length})
            </h2>
          </div>

          {writing.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-500">
              No writing yet. Try a writing task in Practice.
            </div>
          ) : (
            writing.map((item) => <WritingCard key={item.id} item={item} />)
          )}
        </section>
      </div>
    </main>
  );
}
