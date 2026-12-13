'use client';

import { useRef, useState } from 'react';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';

export default function ReportFeedback({ kind, feedbackId, edits }: {
  kind: 'writing' | 'attempt' | 'take'; feedbackId?: string | null;
  edits: Array<{ before: string; after: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  // Review cards hidden by this report (task 37 · F5), and their Undo.
  const [hidden, setHidden] = useState<string[]>([]);
  const [undoState, setUndoState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const epoch = useRef(browserDeletionGeneration());
  if (!feedbackId || !edits.length) return null;
  async function send() {
    setState('sending');
    try {
      const response = await fetch('/api/feedback/report', { method: 'POST', headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: epoch.current }, body: JSON.stringify({ kind, feedbackId, editIndex: index }) });
      if (!response.ok) { setState('error'); return; }
      const data = await response.json().catch(() => null);
      setHidden(Array.isArray(data?.hiddenCardIds) ? data.hiddenCardIds : []);
      setState('sent');
    } catch { setState('error'); }
  }
  async function undo() {
    setUndoState('busy');
    try {
      let ok = true;
      for (const cardId of hidden) {
        const response = await fetch('/api/feedback/undo-card', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cardId }) });
        if (!response.ok) ok = false;
      }
      setUndoState(ok ? 'done' : 'error');
    } catch { setUndoState('error'); }
  }
  if (state === 'sent') return (
    <div className="space-y-1 text-xs">
      <p role="status" className="text-emerald-800">Sent for review. Thank you.</p>
      {hidden.length > 0 && undoState === 'idle' && (
        <p className="text-stone-700">
          Your Review card for this change is hidden too.{' '}
          <button type="button" onClick={() => void undo()} className="min-h-9 text-indigo-800 underline">Undo</button>
        </p>
      )}
      {undoState === 'busy' && <p className="text-stone-600">Putting it back…</p>}
      {undoState === 'done' && <p role="status" className="text-emerald-800">It is back in your Review.</p>}
      {undoState === 'error' && <p role="alert" className="text-rose-700">We could not put it back. Please try again.</p>}
    </div>
  );
  return <div className="space-y-2 text-xs text-stone-700">
    <button type="button" onClick={() => setOpen(!open)} className="min-h-9 text-indigo-800 underline">This feedback looks wrong</button>
    {open && <div className="space-y-2">
      <label className="block">Choose the change to report
        <select value={index} onChange={event => setIndex(Number(event.target.value))} className="mt-1 block max-w-full rounded border border-stone-300 bg-white p-2 text-sm">
          {edits.map((edit, i) => <option value={i} key={i}>{edit.before} → {edit.after}</option>)}
        </select>
      </label>
      <p>Only this change and its feedback ID will be sent for review.</p>
      <button type="button" disabled={state === 'sending'} onClick={() => void send()} className="min-h-10 rounded border border-indigo-300 bg-white px-3 text-sm text-indigo-900">{state === 'sending' ? 'Sending…' : 'Send for review'}</button>
      {state === 'error' && <p role="alert">Could not send. Please try again.</p>}
    </div>}
  </div>;
}
