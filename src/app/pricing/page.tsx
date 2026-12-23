import { CONTACT_EMAIL } from '@/lib/contact.mjs';
import Link from 'next/link';

// Task 49 (7.66). Only claims the app keeps today: AI feedback has a daily
// limit, conversations are turn by turn, and the teacher console is staff-only.
// No price and no upgrade button until the owner chooses a launch price.
const INCLUDED = [
  'Daily AI speaking and writing feedback, and pronunciation practice',
  'Writing practice with feedback and help to say it better',
  'Practice conversations with an AI partner, from B1 to B2',
  'Practice for your mistakes and a place to save your work',
];

export default function PricingPage() {
  return (
    <main className="mx-auto flex min-h-[calc(100vh-140px)] max-w-4xl items-center justify-center px-4 py-12 sm:px-6">
      <div className="grid w-full gap-6 rounded-2xl border border-stone-200 bg-white p-8 shadow-xs md:grid-cols-12 md:items-center">
        <div className="space-y-4 md:col-span-7">
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
            Fluency Studio Pro · B1 → B2
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-stone-900">
            Full Access to Fluency Studio
          </h1>
          <p className="text-sm leading-6 text-stone-600">
            Prepare for B2 with speaking and writing feedback. Practise conversations and review mistakes.
          </p>
          <ul className="space-y-2 pt-2 text-sm text-stone-700">
            {INCLUDED.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-5 rounded-2xl border border-stone-200 bg-stone-50 p-6 text-center md:col-span-5">
          <p className="text-2xl font-bold text-stone-900">Free during the pilot</p>
          <p className="text-sm text-stone-700"><a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-indigo-700 underline">Schools: contact us</a></p>

          <Link href="/labs" className="inline-block text-xs font-semibold text-indigo-700 hover:underline">
            Try speaking and writing practice →
          </Link>
        </div>
      </div>
    </main>
  );
}
