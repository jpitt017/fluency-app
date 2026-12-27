import Link from 'next/link';
import { MessagesSquare, Mic, PenLine, Shapes, Volume2, type LucideIcon } from 'lucide-react';
import DeletionEpochSync from '@/components/b1b2/DeletionEpochSync';
import OpenPracticeToolFromHash from '@/components/b1b2/OpenPracticeToolFromHash';
import RefreshCurrentWeekOnVisit from '@/components/b1b2/RefreshCurrentWeekOnVisit';
import { loadPageDeletionEpoch } from '@/lib/b1b2/page-deletion-epoch';
import { loadPracticeWeek } from '@/lib/curriculum/practice-week';
import { PRACTICE_TOOLS, practiceToolHref, practiceToolText } from '@/lib/curriculum/practice-tools.mjs';

export const dynamic = 'force-dynamic';

const ICONS: Record<string, LucideIcon> = {
  writing: PenLine,
  speaking: Mic,
  pronunciation: Volume2,
  'verb-forms': Shapes,
  discuss: MessagesSquare,
};

/** The Practice hub: five cards, each opening its own page (7.57). */
export default async function PracticePage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const { viewer, weekNumber, fromWeek } = await loadPracticeWeek((await searchParams).week);
  const deletionEpoch = await loadPageDeletionEpoch();
  const week = fromWeek ? weekNumber : null;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:py-10">
      <DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} />
      <RefreshCurrentWeekOnVisit enabled={viewer.signedIn} currentWeek={fromWeek ? undefined : weekNumber} />
      <OpenPracticeToolFromHash week={week} />
      <header>
        {week && (
          <Link href={`/week/${week}`} prefetch={false} className="inline-flex min-h-11 items-center text-small font-semibold text-primary">← Back to Week {week}</Link>
        )}
        <h1 tabIndex={-1} data-route-heading className="font-serif text-title font-semibold">Practice</h1>
        <p className="mt-2 text-body text-ink-soft">Choose what to practise. Get feedback to help you improve.</p>
      </header>
      <ul className="grid gap-3 sm:grid-cols-2">
        {PRACTICE_TOOLS.map((tool) => {
          const Icon = ICONS[tool.key];
          return (
            <li key={tool.key}>
              <Link
                href={practiceToolHref(tool.key, week)}
                prefetch={false}
                data-practice-card={tool.key}
                className="flex h-full gap-3 rounded-card border border-line bg-white p-4 shadow-card transition-colors hover:border-primary"
              >
                <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary">
                  <Icon className="h-5 w-5" strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-ink">{tool.title}</span>
                  <span className="mt-1 block text-small text-ink-soft">{practiceToolText(tool, weekNumber)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Link href="/portfolio" prefetch={false} className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline">See my work</Link>
    </main>
  );
}
