'use client';

import { useState } from 'react';
import { createClient } from '@/utils/supabase/client';

export default function SignOutButton() {
  const [busy, setBusy] = useState(false);

  async function handleSignOut() {
    setBusy(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={busy}
      className="inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-white px-4 text-small font-semibold text-ink hover:bg-stone-100"
    >
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
  );
}
