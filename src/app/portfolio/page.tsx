import Link from 'next/link';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import SpeakingRecording from '@/components/b1b2/SpeakingRecording';
import { ChangedText } from '@/components/labs/WritingFeedbackView';
import { bandChangeGroups, writingFeedbackDisplay } from '@/lib/b1b2/writing-revision.mjs';
import { filterWritingAdvice, learnerFacingText, specificWritingNextStep } from '@/lib/b1b2/writing-feedback-quality.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { loadPortfolio, loadInputReflections, type SavedInputReflection, type SavedRecording, type SavedWriting } from '@/lib/curriculum/work-storage';
import { loadTeacherFeedback, type LearnerTeacherFeedback } from '@/lib/curriculum/teacher-feedback';
import { recordingTargetKey } from '@/lib/b1b2/teacher-feedback.mjs';
import TeacherFeedbackCard from '@/components/b1b2/TeacherFeedbackCard';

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

function commentsFor(map: Map<string, LearnerTeacherFeedback[]>, key: string | null) {
  if (!key) return [];
  return map.get(key) ?? [];
}

function SpeakingCard({ item, comments }: { item: SavedRecording; comments: LearnerTeacherFeedback[] }) {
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

      {comments.length > 0 && (
        <TeacherFeedbackCard
          items={comments.map((comment) => ({
            id: comment.id,
            comment: comment.comment,
            teacherName: comment.teacherName,
            age: comment.age,
          }))}
          testId="portfolio-teacher-feedback"
        />
      )}
    </article>
  );
}

/**
 * Pair each Draft 2 with its Draft 1, newest first. A Draft 2 whose first draft
 * is not in the list is shown on its own.
 */
function groupWriting(items: SavedWriting[]): SavedWriting[][] {
  const ids = new Set(items.map((item) => item.id));
  const groups: SavedWriting[][] = [];
  const placed = new Set<string>();
  for (const item of items) {
    if (placed.has(item.id)) continue;
    if (item.revisedFrom && ids.has(item.revisedFrom)) continue; // shown with its Draft 1
    const revision = items.find((other) => other.revisedFrom === item.id);
    const group = revision ? [item, revision] : [item];
    group.forEach((g) => placed.add(g.id));
    groups.push(group);
  }
  return groups;
}

/** One saved draft. Draft 2 shows what went up since Draft 1. */
function WritingCard({
  item,
  label,
  previous,
  comments = [],
}: {
  item: SavedWriting;
  label: string | null;
  previous?: SavedWriting | null;
  comments?: LearnerTeacherFeedback[];
}) {
  const feedback = asRecord(item.feedback);
  const areas = asRecord(feedback.areas);
  const badges = areaBadgeList(
    [
      { key: 'content', label: 'Did you answer the task?', ai: areas.content as AreaMark | null },
      { key: 'communicative_achievement', label: 'Right style for the reader?', ai: areas.communicative_achievement as AreaMark | null },
      { key: 'organisation', label: 'Easy to follow?', ai: areas.organisation as AreaMark | null },
      { key: 'language', label: 'Grammar and words', ai: areas.language as AreaMark | null },
    ],
    asRecord(feedback.teacherAreaMarks) as Record<string, number> | null,
  );
  const summary = filterWritingAdvice(text(feedback.summary) ?? '', { learnerText: item.body });
  const corrected = text(feedback.corrected) ?? text(feedback.upgrade);
  const b2Text = text(feedback.b2Text);
  const b2Upgrades = Array.isArray(feedback.b2Upgrades)
    ? (feedback.b2Upgrades as Array<Record<string, unknown>>)
    : [];
  const developmentPoint = asRecord(feedback.developmentPoint);
  const developmentArea = developmentPoint.area === 'content' || developmentPoint.area === 'organisation'
    ? developmentPoint.area : null;
  const developmentLabel = text(developmentPoint.label);
  const developmentAdvice = learnerFacingText(text(developmentPoint.advice) ?? '');
  const developmentReason = learnerFacingText(text(developmentPoint.reason) ?? '');
  const hasDevelopmentPoint = Boolean(
    developmentArea && developmentLabel && developmentAdvice && developmentReason
    && specificWritingNextStep(developmentAdvice, { learnerText: item.body }),
  );
  const correctionPoints = item.corrections
    .map((entry) => asRecord(entry))
    .filter((entry) => text(entry.original) && text(entry.corrected_sentence) && entry.error_category !== 'spelling')
    .slice(0, hasDevelopmentPoint && developmentArea === 'content' ? 2 : 3);
  const showDevelopmentPoint = hasDevelopmentPoint
    && (developmentArea === 'content' || correctionPoints.length < 3);
  const display = writingFeedbackDisplay({
    draftText: item.body,
    corrected: corrected ?? '',
    correctedAvailable: feedback.correctedAvailable !== false,
    corrections: item.corrections,
    upgrades: Array.isArray(feedback.b2Upgrades) ? b2Upgrades : undefined,
    b2Text: b2Text ?? '',
    developmentPoint: hasDevelopmentPoint ? developmentPoint : null,
  });
  const closingNote = text(feedback.closingNote);
  const bandGroups = previous
    ? bandChangeGroups(
        asRecord(previous.feedback).areas as Parameters<typeof bandChangeGroups>[0],
        areas as Parameters<typeof bandChangeGroups>[1],
      )
    : [];
  const skip = asRecord(feedback.revisionSkip);
  const skipReason = text(skip.reason);
  return (
    <article className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-indigo-700">
          {weekLabel(item.weekNumber, item.source)}
          {label && <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800">{label}</span>}
          <span className="ml-2 font-normal text-stone-500">
            {new Date(item.createdAt).toLocaleString()}
            {item.wordCount ? ` · ${item.wordCount} words` : ''}
          </span>
        </span>
        {badges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="How you did (estimate)">
            <span className="text-[11px] text-stone-500">How you did (estimate):</span>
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

      {bandGroups.length > 0 && (
        <div className="text-xs font-semibold text-stone-700" data-testid="portfolio-band-changes">
          {bandGroups.map((group) => (
            <p key={group.direction}>{group.direction}: {group.changes.map((change) => change.text).join(', ')} (estimate)</p>
          ))}
        </div>
      )}

      <p className="whitespace-pre-line rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-800">
        {item.body}
      </p>

      {summary && <p className="text-xs leading-5 text-stone-600">{summary}</p>}
      {display.showNoCorrections && Array.isArray(feedback.b2Upgrades) && (
        <p className="text-xs text-emerald-900">No language errors were flagged in this draft.</p>
      )}
      {(correctionPoints.length > 0 || showDevelopmentPoint) && (
        <section aria-label="Fix these first" className="space-y-2 rounded-lg border border-stone-200 bg-stone-50/60 p-3 text-xs leading-5 text-stone-700">
          <strong className="block text-stone-900">Fix these first</strong>
          <ol className="list-decimal space-y-2 pl-4">
            {correctionPoints.map((point, index) => (
              <li key={index}>
                <span className="text-stone-600"><strong>Their words:</strong> {text(point.original)}</span>
                <span className="block font-medium text-emerald-900"><span aria-hidden="true">→ </span><strong>Corrected words:</strong> {text(point.corrected_sentence)}</span>
                <span className="block">{learnerFacingText(text(point.explanation) ?? '')}</span>
              </li>
            ))}
            {showDevelopmentPoint && (
              <li data-testid="portfolio-writing-development-point" className="rounded-lg border-l-4 border-indigo-500 bg-indigo-50/40 p-3 text-xs leading-5 text-stone-700">
                <strong className="block text-indigo-900">{developmentLabel}</strong>
                <span className="block"><strong>Do this:</strong> {developmentAdvice}</span>
                <span>{developmentReason}</span>
              </li>
            )}
          </ol>
        </section>
      )}
      {closingNote && <p className="text-xs leading-5 text-stone-600">{closingNote}</p>}

      {display.showCorrected && corrected && (
        <div className="space-y-1 rounded-lg border-l-4 border-emerald-500 bg-emerald-50/40 p-3 text-xs leading-5 text-stone-700">
          <strong className="block text-emerald-900">Corrected</strong>
          <ChangedText before={item.body} after={corrected} className="text-xs leading-5" />
        </div>
      )}

      {b2Upgrades.length > 0 && (
        <div className="space-y-1 rounded-lg border-l-4 border-indigo-400 bg-indigo-50/40 p-3 text-xs leading-5 text-stone-700">
          <strong className="block text-indigo-900">Make it B2</strong>
          <ul className="list-disc space-y-1 pl-4">
            {b2Upgrades.map((u, index) => (
              <li key={index}>
                {(u.kind === 'linker' || u.kind === 'vocabulary') && (
                  <strong className="mr-1 text-indigo-900">
                    {u.kind === 'linker' ? 'Cohesion:' : 'Precise vocabulary:'}
                  </strong>
                )}
                <span className="text-stone-600">{text(u.original)}</span> → <span className="font-semibold">{text(u.b2)}</span>
                {text(u.reason) && <span className="block text-stone-600">{text(u.reason)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {display.showB2Text && b2Text && (
        <div className="rounded-lg border-l-4 border-indigo-500 bg-white p-3 text-xs leading-5 text-stone-800">
          <strong className="block text-indigo-900">Your text at B2</strong>
          <span className="whitespace-pre-line">{b2Text}</span>
        </div>
      )}

      {skipReason && (
        <p className="text-xs text-stone-700" data-testid="portfolio-skip">
          Second draft skipped, counted as <strong>with help</strong>. Reason: {skipReason}
        </p>
      )}

      {comments.length > 0 && (
        <TeacherFeedbackCard
          items={comments.map((comment) => ({
            id: comment.id,
            comment: comment.comment,
            teacherName: comment.teacherName,
            age: comment.age,
          }))}
          testId="portfolio-teacher-feedback"
        />
      )}
    </article>
  );
}

/** Draft 1 with its revision (Draft 2) directly below it, when there is one. */
function WritingGroup({
  items,
  comments,
}: {
  items: SavedWriting[];
  comments: Map<string, LearnerTeacherFeedback[]>;
}) {
  const [first, second] = items;
  return (
    <div className="space-y-3" data-testid="portfolio-writing-pair">
      <WritingCard
        item={first}
        label={first.revisedFrom ? 'Draft 2 · revised' : second ? 'Draft 1 · first draft' : null}
        previous={null}
        comments={commentsFor(comments, `writing:${first.id}`)}
      />
      {second && (
        <WritingCard
          item={second}
          label="Draft 2 · revised"
          previous={first}
          comments={commentsFor(comments, `writing:${second.id}`)}
        />
      )}
    </div>
  );
}

function ReflectionCard({ item }: { item: SavedInputReflection }) {
  return <article className="space-y-2 rounded-2xl border border-stone-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-semibold text-indigo-700">Week {item.week} · {item.skill === 'reading' ? 'Reading' : 'Listening'}</span>
      <span className="text-xs text-stone-500">{LEARNER_MESSAGES.saved} {new Date(item.updatedAt).toLocaleString()}</span>
    </div>
    <p className="whitespace-pre-line rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-800">{item.response}</p>
  </article>;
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
  const [{ writing, recordings }, feedback, reflections] = await Promise.all([
    loadPortfolio(supabase, user.id, 100),
    loadTeacherFeedback(supabase, user.id, { limit: 200 }),
    loadInputReflections(supabase, user.id, { limit: 200 }),
  ]);
  // Comments keyed the same way the cards already identify their work: a
  // writing's id, or a recording's playback route (which names its own row).
  const commentsByTarget = new Map<string, LearnerTeacherFeedback[]>();
  for (const comment of feedback.items) {
    const list = commentsByTarget.get(comment.targetKey) ?? [];
    list.push(comment);
    commentsByTarget.set(comment.targetKey, list);
  }

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">Your work</p>
          <h1 className="mt-1 font-serif text-3xl font-bold tracking-tight text-stone-900">
            My work
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-stone-600">
            Speaking and writing from all weeks and Practice are visible to you and your teacher.
            Your optional reading and listening reflections are unmarked and private to you.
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
              <SpeakingCard
                key={`${item.kind}-${item.recordingUrl}-${item.createdAt}`}
                item={item}
                comments={commentsFor(commentsByTarget, recordingTargetKey(item.recordingUrl))}
              />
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
            groupWriting(writing).map((group) => (
              <WritingGroup key={group[0].id} items={group} comments={commentsByTarget} />
            ))
          )}
        </section>
      </div>

      <section className="space-y-4" data-testid="portfolio-reflections">
        <div>
          <h2 className="font-serif text-xl font-bold text-stone-900">
            Reading &amp; listening reflections ({reflections.items.length})
          </h2>
          <p className="mt-1 text-sm text-stone-600">Optional, unmarked responses saved from the week pages. Only you can see these.</p>
        </div>
        {reflections.items.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {reflections.items.map((item) => <ReflectionCard key={`${item.week}:${item.skill}`} item={item} />)}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-500">
            {reflections.supported
              ? 'No reflections saved yet. Add an optional reflection after a reading or listening task.'
              : 'Cross-device reflection storage will appear here once the database update is active.'}
          </div>
        )}
      </section>
    </main>
  );
}
