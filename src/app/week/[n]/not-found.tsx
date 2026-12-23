'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { weekNotOpenText } from '@/lib/curriculum/dashboard-weeks.mjs';

/** A week that is not open yet says when it opens (task 49 · 7.25). */
export default function WeekNotOpen() {
  const { n } = useParams<{ n?: string }>();
  return <main className="mx-auto max-w-3xl space-y-4 px-4 py-16">
    <h1 className="font-serif text-3xl font-semibold">{weekNotOpenText(n)}</h1>
    <p>You can go on with the weeks that are open now.</p>
    <Link href="/dashboard" className="inline-block rounded-xl bg-indigo-700 px-5 py-3 font-semibold text-white">Back to this week</Link>
  </main>;
}
