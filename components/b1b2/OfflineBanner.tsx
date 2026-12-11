'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { UPDATE_READY_MESSAGE } from '@/lib/curriculum/learner-messages.mjs';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

export default function OfflineBanner() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const reloading = useRef(false);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let mounted = true;
    let registration: ServiceWorkerRegistration | null = null;
    let installing: ServiceWorker | null = null;
    const onStateChange = () => {
      if (mounted && registration?.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting);
    };
    const onUpdateFound = () => {
      installing?.removeEventListener('statechange', onStateChange);
      installing = registration?.installing ?? null;
      installing?.addEventListener('statechange', onStateChange);
    };
    const onControllerChange = () => {
      if (reloading.current) window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    navigator.serviceWorker.register('/sw.js').then((value) => {
      if (!mounted) return;
      registration = value;
      onStateChange();
      registration.addEventListener('updatefound', onUpdateFound);
      onUpdateFound();
    }).catch(() => {
      /* Registration is best-effort. */
    });
    return () => {
      mounted = false;
      registration?.removeEventListener('updatefound', onUpdateFound);
      installing?.removeEventListener('statechange', onStateChange);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  if (online && !waiting) return null;
  return (
    <>
      {waiting && <div role="status" className="flex flex-wrap items-center justify-center gap-2 border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-sm text-indigo-950">
        <span>{UPDATE_READY_MESSAGE} —</span>
        <button type="button" className={SECONDARY_ACTION_BUTTON_CLASS} onClick={() => {
          reloading.current = true;
          waiting.postMessage({ type: 'SKIP_WAITING' });
        }}>Reload</button>
      </div>}
      {!online && <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900">
        You are offline — previously opened lessons, curriculum pages, and reading inputs remain available; AI scoring and syncing will resume when reconnected.
      </div>}
    </>
  );
}
