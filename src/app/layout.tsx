import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/newsreader/600.css';
import '@fontsource/newsreader/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import './globals.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import BackButtonGuard from '@/components/b1b2/BackButtonGuard';
import AppHeader from '@/components/b1b2/AppHeader';
import IssueReporter from '@/components/b1b2/IssueReporter';
import ReportProblemButton from '@/components/b1b2/ReportProblemButton';
import RouteFocus from '@/components/b1b2/RouteFocus';
import OfflineBanner from '@/components/b1b2/OfflineBanner';
import DataDeletedElsewhereNotice from '@/components/b1b2/DataDeletedElsewhereNotice';
import AdultConfirmationBanner from '@/components/b1b2/AdultConfirmationBanner';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { isImprovedAnswerTtsEnabled } from '@/lib/b1b2/improved-tts-config.mjs';
import { loadHeaderSummary } from '@/lib/b1b2/data';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Fluency Studio · English B1 → B2',
  description:
    'Practise English speaking and writing, and review your mistakes. For adults (18+).',
  manifest: '/manifest.webmanifest',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [summary, week] = await Promise.all([loadHeaderSummary(), currentLearnerWeek()]);
  const pricingEnabled = process.env.NEXT_PUBLIC_PILOT_PRICING_ENABLED === 'true';
  // Only this public boolean reaches HTML; the key remains on the server.
  const britishAudioEnabled = isImprovedAnswerTtsEnabled(process.env.IMPROVED_ANSWER_TTS_ENABLED)
    && Boolean(process.env.ELEVENLABS_API_KEY);
  const isStaff = summary.role === 'teacher' || summary.role === 'admin';

  return (
    <html lang="en" data-scroll-behavior="smooth" data-british-audio-enabled={britishAudioEnabled ? 'true' : 'false'}>
      <body className="min-h-screen bg-[#faf9f6] text-stone-900 antialiased">
        <BackButtonGuard />
        <OfflineBanner />
        <DataDeletedElsewhereNotice />
        <AppHeader summary={summary} week={week} pricingEnabled={pricingEnabled} />
        {/* Task 47: one-time, non-blocking 18+ confirmation for older accounts. */}
        {summary.signedIn && summary.adultConfirmed === false && <AdultConfirmationBanner />}
        <RouteFocus />
        <IssueReporter signedIn={summary.signedIn} isStaff={isStaff} />
        <div className="min-h-[calc(100vh-118px)]">{children}</div>
        <footer className="border-t border-stone-200 bg-white/60 pt-6 pb-20">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 text-xs text-stone-500 sm:px-6">
            <p>Fluency Studio · English B1 → B2 for adults (18+) (focused B2 preparation, not an exam guarantee)</p>
            <div className="flex flex-wrap items-center gap-x-4">
              {isStaff && <><Link href="/curriculum" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800">Curriculum</Link>
              <Link href="/assessments" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800">Assessments</Link></>}
              <Link href="/labs" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800">{isStaff ? 'Labs' : 'Practice'}</Link>
              <Link href="/review" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800">Review</Link>
              {pricingEnabled && <Link href="/pricing" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800">Pricing</Link>}
              <Link href="/privacy" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800">Privacy</Link>
              <Link href="/terms" className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800">Terms</Link>
              <span data-footer-report><ReportProblemButton className="inline-flex min-h-11 min-w-11 items-center justify-center hover:text-stone-800" /></span>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
