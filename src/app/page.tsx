import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  Award,
  BookOpen,
  Compass,
  Mic,
  PenLine,
  RotateCcw,
} from 'lucide-react';
import { getViewer } from '@/lib/b1b2/data';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';

export const dynamic = 'force-dynamic';

/**
 * The page for visitors. A signed-in learner has one home screen, the
 * dashboard (task 49 · 7.69).
 */
export default async function Home() {
  const viewer = await getViewer();
  if (viewer.signedIn) redirect('/dashboard');
  const week = await currentLearnerWeek();

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <section className="grid gap-8 lg:grid-cols-12 lg:items-center">
        <div className="space-y-5 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-stone-200/90 bg-white px-3.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>CEFR B1 → B2 · Fluency Studio · For adults (18+)</span>
          </div>

          <h1 className="font-serif text-3xl font-semibold leading-[1.1] tracking-tight text-stone-900 sm:text-4xl lg:text-[2.85rem]">
            A calm, focused workspace to reach{' '}
            <span className="italic text-indigo-700">solid B2 English.</span>
          </h1>

          <p className="max-w-xl text-sm leading-6 text-stone-600 sm:text-[15px]">
            Practise conversations and pronunciation. Get feedback on your writing.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/labs"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-950/15 transition hover:-translate-y-0.5 hover:bg-indigo-800"
            >
              <Mic className="h-4 w-4" />
              <span>Open speaking and writing practice</span>
            </Link>
            <Link
              href="/onboarding/placement"
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 shadow-2xs transition hover:border-stone-400 hover:bg-stone-50"
            >
              <Compass className="h-4 w-4 text-indigo-700" />
              <span>Placement Check</span>
            </Link>
            <Link
              href={`/week/${week}`}
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 shadow-2xs transition hover:border-stone-400 hover:bg-stone-50"
            >
              <BookOpen className="h-4 w-4 text-indigo-700" />
              <span>Start this week</span>
            </Link>
          </div>
        </div>

        <aside className="space-y-3 rounded-2xl border border-stone-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(24,24,27,0.04),0_12px_32px_-16px_rgba(24,24,27,0.08)] lg:col-span-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Practice</p>
          <Link
            href="/labs"
            className="flex items-start gap-3 rounded-xl border border-stone-100 bg-stone-50/80 p-3.5 transition hover:border-indigo-200 hover:bg-indigo-50/30"
          >
            <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" />
            <div>
              <p className="text-xs font-bold text-stone-900">Writing and speaking practice</p>
              <p className="mt-0.5 text-xs text-stone-600">
                See what you said and get feedback.
              </p>
            </div>
          </Link>
          <Link
            href="/review"
            className="flex items-start gap-3 rounded-xl border border-stone-100 bg-stone-50/80 p-3.5 transition hover:border-indigo-200 hover:bg-indigo-50/30"
          >
            <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="text-xs font-bold text-stone-900">Practise your mistakes</p>
              <p className="mt-0.5 text-xs text-stone-600">
                Practise the mistakes from your speaking and writing.
              </p>
            </div>
          </Link>
          <Link
            href="/portfolio"
            className="flex items-start gap-3 rounded-xl border border-stone-100 bg-stone-50/80 p-3.5 transition hover:border-indigo-200 hover:bg-indigo-50/30"
          >
            <Award className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <p className="text-xs font-bold text-stone-900">My work</p>
              <p className="mt-0.5 text-xs text-stone-600">
                Listen to your recordings and read feedback on your writing.
              </p>
            </div>
          </Link>
        </aside>
      </section>
    </main>
  );
}
