'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { clearGrammarPositions } from '@/lib/curriculum/grammar-practice-position.mjs';
import { clearImprovedAnswerTtsCache } from '@/lib/b1b2/speech';
import { clearLearnerBrowserState } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { announceLearningDataDeleted } from '@/lib/b1b2/learning-data-deleted.mjs';

export default function DeleteDataButton({ userId, hasSubscription = false }: { userId: string | null; hasSubscription?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = typed.trim().toUpperCase() === 'DELETE';

  // The browser's own modal: it holds the focus, closes with Escape and gives
  // the focus back to the button that opened it. Cancel has the first focus.
  useEffect(() => {
    if (confirming && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [confirming]);

  function close() {
    if (busy) return;
    dialog.current?.close();
  }

  async function handleDelete() {
    if (!ready) return;
    setBusy(true);
    setStatus('');
    try {
      // Persist the signed receipt before asking the server to remove files.
      // If the final response is lost, the same receipt safely checks the same
      // job on retry instead of deleting any new work a second time.
      if (!userId) throw new Error('Sign in required.');
      const receiptKey = `learning-data-deletion:${userId}`;
      let receipt = window.localStorage.getItem(receiptKey);
      if (!receipt) {
        const begin = await fetch('/api/account/delete-data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirm: 'DELETE', phase: 'begin' }),
        });
        const data = (await begin.json().catch(() => null)) as { error?: string; pending?: boolean; receipt?: string } | null;
        if (!begin.ok || !data?.pending || !data.receipt) {
          setStatus(data?.error || 'We could not start deleting your data. Please try again.');
          return;
        }
        receipt = data.receipt;
        // If browser storage is disabled, stop before any files are removed.
        window.localStorage.setItem(receiptKey, receipt);
      }
      const res = await fetch('/api/account/delete-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE', phase: 'finish', receipt }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; code?: string; deleted?: boolean; alreadyCompleted?: boolean } | null;
      if (!res.ok || !data?.deleted) {
        if (data?.code === 'stale_receipt') {
          // A different job, or a finished job from before a key change, makes
          // this receipt unusable. A new request would delete newer work, so the
          // learner must read the explanation and type DELETE again.
          try { window.localStorage.removeItem(receiptKey); } catch { /* allow retry if storage recovers */ }
          setTyped('');
          setStatus("We can't check your earlier request. It may already be finished, so look at your work first. If you confirm again, we'll delete everything you have now.");
        } else {
          setStatus(data?.error || 'Deletion is pending. Some files may already be gone. Please try again.');
        }
        return;
      }
      if (!data.alreadyCompleted) {
        try {
          // Everything this device stored about the deleted work: writing-draft
          // backups (which would otherwise re-create a deleted draft), grammar
          // positions, step progress, listening plays, the in-memory audio, and
          // the epoch cookie — the refresh below sets the new one.
          clearLearnerBrowserState();
          clearGrammarPositions(window.localStorage, userId);
          clearImprovedAnswerTtsCache();
          // Recordings that are not saved yet, on any open page of this browser.
          announceLearningDataDeleted();
        } catch {
          // Server deletion is complete even if browser storage is unavailable.
        }
      }
      try { window.localStorage.removeItem(receiptKey); } catch { /* same */ }
      setStatus(data.alreadyCompleted
        ? 'Your earlier deletion is complete. Data created afterwards was not deleted; start a new request if you want to erase it.'
        : 'Your data has been deleted.');
      dialog.current?.close();
      router.refresh();
    } catch (err) {
      console.error('[delete-data] request failed:', err);
      setStatus('Deletion could not finish. Some files may already be gone. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => { setStatus(''); setConfirming(true); }}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>Delete my learning data &amp; recordings</span>
      </button>
      {confirming && (
        <dialog
          ref={dialog}
          aria-labelledby="delete-data-title"
          aria-describedby="delete-data-body"
          onCancel={(event) => { if (busy) event.preventDefault(); }}
          onClose={() => { setConfirming(false); setTyped(''); }}
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-800 shadow-xl backdrop:bg-stone-900/40"
        >
          <h3 id="delete-data-title" className="text-lg font-semibold text-stone-900">Delete all your learning data?</h3>
          <p id="delete-data-body" className="mt-2 leading-6">
            This deletes your recordings, your writing, your answers, your review cards and your feedback. It also deletes your saved words, your extra listening and reading (minutes and notes), your Review time and your test results. You can&apos;t get them back. Your account and your pilot access stay, so you can start again.
            {hasSubscription && <> If you pay for Fluency Studio, deleting your data doesn&apos;t cancel your payment. To cancel it, use the email address on this page.</>}
          </p>
          <label htmlFor="delete-data-confirm" className="mt-4 block font-semibold">Type DELETE to confirm</label>
          <input
            id="delete-data-confirm"
            type="text"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base text-stone-900"
          />
          {status && <p role="alert" className="mt-3 text-sm font-medium text-rose-800">{status}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !ready}
              onClick={() => void handleDelete()}
              className="min-h-11 rounded-lg bg-rose-700 px-4 py-2 font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              {busy ? 'Deleting…' : 'Delete my data'}
            </button>
            <button
              type="button"
              autoFocus
              disabled={busy}
              onClick={close}
              className="min-h-11 rounded-lg border border-stone-300 bg-white px-4 py-2 font-semibold text-stone-700"
            >
              Cancel
            </button>
          </div>
        </dialog>
      )}
      {!confirming && status && <p role="status" className="text-xs font-medium text-stone-700">{status}</p>}
    </div>
  );
}
