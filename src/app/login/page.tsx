import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/b1b2/data';
import {
  emailLinksEnabled,
  EMAIL_LINKS_ENABLED_ENV,
  safeNextPath,
  SIGNUPS_ENABLED_ENV,
  signupsEnabled,
} from '@/lib/auth/email-links.mjs';
import LoginForm from './LoginForm';

type LoginSearchParams = Promise<{ next?: string | string[]; mode?: string | string[] }>;

export default async function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  const [viewer, params] = await Promise.all([getViewer(), searchParams]);
  // A signed-in learner has nothing to do here (7.68), except set a new password
  // from a reset link, which needs the signed-in session.
  if (viewer.signedIn && params.mode !== 'update-password') {
    const next = safeNextPath(typeof params.next === 'string' ? params.next : null, null);
    redirect(next.startsWith('/login') ? '/dashboard' : next);
  }
  // Read on the server and passed in, so the setting is evaluated when the page
  // is requested rather than frozen into the client bundle at build time.
  const emailLinks = emailLinksEnabled(process.env[EMAIL_LINKS_ENABLED_ENV]);
  const signupsOpen = signupsEnabled(process.env[SIGNUPS_ENABLED_ENV]);
  return (
    <main className="flex min-h-[calc(100vh-140px)] items-start justify-center px-4 py-6 sm:items-center sm:py-10">
      <Suspense fallback={<div className="mx-auto h-80 w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8" />}>
        <LoginForm emailLinks={emailLinks} signupsOpen={signupsOpen} />
      </Suspense>
    </main>
  );
}
