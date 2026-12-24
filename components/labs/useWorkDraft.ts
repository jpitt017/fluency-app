'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LEARNER_MESSAGES, LEARNER_SAVE_STATES } from '@/lib/curriculum/learner-messages.mjs';
import { DELETION_EPOCH_HEADER, pageDeletionGeneration, storedCopyIsCurrent } from '@/lib/b1b2/deletion-epoch.mjs';
import { noticeDataDeletedElsewhere } from '@/lib/b1b2/data-deleted-elsewhere.mjs';

/**
 * Draft autosave with an honest save indicator.
 *
 * The account is the source of truth: every change is sent to
 * `POST /api/writing/draft` (debounced), and the same draft is read back when
 * the learner opens the task on any device or after signing in. localStorage is
 * only an offline backup — a crash, a closed tab or a lost connection keeps the
 * words, and the backup is re-sent to the server as soon as one is available.
 *
 * The indicator reports the real state, and only claims what it knows:
 *   'idle'    → nothing                      nothing typed yet
 *   'saving'  → "Saving…"
 *   'saved'   → "Saved ✓ (hh:mm)"            server confirmed
 *   'offline' → "Not saved yet — check your connection"   a save failed
 *   'signed-out' → "Not saved — sign in to keep this on your other devices"
 *
 * "Check your connection" belongs to a failed save only. Before any save has
 * happened there is nothing to blame the connection for, so the label is blank.
 */

export type DraftFocus = 'week' | 'labs' | 'lesson' | 'free';
export type SaveState = 'idle' | 'saving' | 'saved' | 'offline' | 'signed-out';

export type ServerDraft = { text: string; planNotes: string[]; updatedAt: string } | null;

const STORAGE_PREFIX = 'fluency:writing-draft:';
const SAVE_DELAY_MS = 1200;

function storageKey(focus: DraftFocus, weekNumber: number | null) {
  return `${STORAGE_PREFIX}${focus}:${weekNumber ?? 'none'}`;
}

/** `generation` is the learner's data generation when the copy was made (absent in older copies). */
type LocalDraft = { text: string; planNotes: string[]; updatedAt: string; generation?: string };

export function readLocalDraft(focus: DraftFocus, weekNumber: number | null): LocalDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(focus, weekNumber));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalDraft>;
    if (typeof parsed?.text !== 'string') return null;
    return {
      text: parsed.text,
      planNotes: Array.isArray(parsed.planNotes)
        ? parsed.planNotes.filter((note): note is string => typeof note === 'string')
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      ...(typeof parsed.generation === 'string' ? { generation: parsed.generation } : {}),
    };
  } catch {
    return null;
  }
}

function writeLocalDraft(focus: DraftFocus, weekNumber: number | null, draft: LocalDraft) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(focus, weekNumber), JSON.stringify(draft));
  } catch {
    /* Quota or private mode: the server copy is what matters. */
  }
}

function clearLocalDraft(focus: DraftFocus, weekNumber: number | null) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey(focus, weekNumber));
  } catch {
    /* ignore */
  }
}

/** Newest of the two copies wins, so a stale server row never overwrites newer local words. */
export function pickNewestDraft(
  server: ServerDraft,
  local: LocalDraft | null,
): { text: string; planNotes: string[] } {
  const serverAt = server?.updatedAt ? Date.parse(server.updatedAt) : -Infinity;
  const localAt = local?.updatedAt ? Date.parse(local.updatedAt) : -Infinity;
  if (local && localAt > serverAt) return { text: local.text, planNotes: local.planNotes };
  if (server) return { text: server.text, planNotes: server.planNotes };
  if (local) return { text: local.text, planNotes: local.planNotes };
  return { text: '', planNotes: [] };
}

/**
 * @param initialDraft the draft the server already loaded for this page
 */
export function useWorkDraft({
  focus,
  weekNumber,
  signedIn,
  initialDraft = null,
}: {
  focus: DraftFocus;
  weekNumber: number | null;
  signedIn: boolean;
  initialDraft?: ServerDraft;
}) {
  // The server and the first browser render must agree. Read the browser-only
  // backup after hydration; otherwise its word count can replace the server's
  // HTML and a completed sequence may hide an unsaved draft.
  const [text, setText] = useState(() => initialDraft?.text ?? '');
  const [planNotes, setPlanNotes] = useState<string[]>(() => initialDraft?.planNotes ?? []);
  const [restored, setRestored] = useState(false);
  // "Saved ✓" must mean the server has it, so a signed-in learner with no saved
  // draft yet starts at 'idle' ("Not saved yet — check your connection") rather
  // than claiming a save that has not happened. A draft the server already
  // loaded is genuinely saved.
  const [state, setState] = useState<SaveState>(
    signedIn ? (initialDraft ? 'saved' : 'idle') : 'signed-out',
  );
  // The words the server confirmed, so a message never claims newer ones are saved.
  const [savedText, setSavedText] = useState<string | null>(signedIn ? initialDraft?.text ?? null : null);
  const [savedAt, setSavedAt] = useState<string | null>(initialDraft?.updatedAt ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ text, planNotes });
  const dirty = useRef(false);
  const submitting = useRef(false);
  const inFlight = useRef(new Set<Promise<void>>());

  useEffect(() => {
    let local = readLocalDraft(focus, weekNumber);
    // A backup from before "Delete my learning data" (on any device) is part of
    // the deleted work: drop it rather than restore and re-send it.
    if (local && !storedCopyIsCurrent(local)) {
      clearLocalDraft(focus, weekNumber);
      local = null;
    }
    const chosen = pickNewestDraft(initialDraft, local);
    // This effect synchronises React with a browser-only external store after
    // hydration; the server cannot read localStorage during its first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setText(chosen.text);
    setPlanNotes(chosen.planNotes);
    // A newer local backup has not yet been confirmed by the server.
    if (local && chosen.planNotes === local.planNotes && signedIn) {
      setState('idle');
      setSavedAt(null);
    }
    setRestored(true);
    // This runs once per task mount, before the autosave effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const push = useCallback((nextText: string, nextNotes: string[]): Promise<void> => {
    if (submitting.current) return Promise.resolve();
    if (!signedIn) {
      setState('signed-out');
      return Promise.resolve();
    }
    setState('saving');
    const request = (async () => {
      try {
        const response = await fetch('/api/writing/draft', {
          method: 'POST',
          // Only the server-loaded page epoch is sent explicitly; without one the
          // proxy keeps using the cookie exactly as before.
          headers: { 'Content-Type': 'application/json', ...(pageDeletionGeneration() ? { [DELETION_EPOCH_HEADER]: pageDeletionGeneration()! } : {}) },
          body: JSON.stringify({ text: nextText, planNotes: nextNotes, weekNumber, source: focus }),
        });
        if (response.ok) {
          const data = (await response.json().catch(() => null)) as { updatedAt?: string } | null;
          // A slower response for older words cannot mark newer edits as saved.
          if (latest.current.text === nextText && latest.current.planNotes === nextNotes) {
            dirty.current = false;
            setState('saved');
            setSavedText(nextText);
            setSavedAt(data?.updatedAt ?? new Date().toISOString());
          }
          return;
        }
        if (response.status === 409) {
          const data = (await response.json().catch(() => null)) as unknown;
          // Deleted on another device: the page notice asks for a reload; the
          // local copy has been cleared with the rest of this page's state.
          if (noticeDataDeletedElsewhere(response.status, data)) {
            dirty.current = false;
            setState('idle');
            return;
          }
        }
        // 401 means the session ended: treat as signed out, and keep the local copy.
        setState(response.status === 401 ? 'signed-out' : 'offline');
      } catch {
        setState('offline');
      }
    })();
    inFlight.current.add(request);
    void request.finally(() => { inFlight.current.delete(request); });
    return request;
  }, [focus, signedIn, weekNumber]);

  // Keep the retry closure pointing at the newest words without touching a ref
  // during render.
  useEffect(() => {
    latest.current = { text, planNotes };
  }, [text, planNotes]);

  // Persist locally on every change; debounce the server write. Wait until the
  // existing backup has been read, so the server's first render cannot erase it.
  useEffect(() => {
    if (!restored) return;
    const generation = pageDeletionGeneration();
    const draft = { text, planNotes, updatedAt: new Date().toISOString(), ...(generation ? { generation } : {}) };
    writeLocalDraft(focus, weekNumber, draft);
    if (!text.trim() && planNotes.every((note) => !note.trim())) return;
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (submitting.current) return;
    timer.current = setTimeout(() => {
      void push(latest.current.text, latest.current.planNotes);
    }, SAVE_DELAY_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, planNotes, restored]);

  // A reconnect (or a return to the tab) retries a draft that failed to save.
  useEffect(() => {
    const retry = () => {
      if (dirty.current) void push(latest.current.text, latest.current.planNotes);
    };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
    };
  }, [push]);

  /** Finish any earlier autosave before the check deletes the working draft. */
  const beginSubmission = useCallback(async () => {
    submitting.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    await Promise.all([...inFlight.current]);
  }, []);

  /** A failed check keeps the local backup and resumes autosaving. */
  const endSubmission = useCallback((saved: boolean) => {
    submitting.current = false;
    if (!saved && dirty.current) {
      timer.current = setTimeout(() => {
        void push(latest.current.text, latest.current.planNotes);
      }, SAVE_DELAY_MS);
    }
  }, [push]);

  /** Called once the text became a submitted version on the server. */
  const markSubmitted = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    dirty.current = false;
    clearLocalDraft(focus, weekNumber);
    setState(signedIn ? 'saved' : 'signed-out');
    setSavedAt(new Date().toISOString());
  }, [focus, signedIn, weekNumber]);

  const textSaved = state === 'saved' && savedText === text;

  return { text, setText, planNotes, setPlanNotes, state, savedAt, textSaved, restored, beginSubmission, endSubmission, markSubmitted, push };
}

export function saveLabel(state: SaveState, savedAt: string | null): string {
  // Nothing typed yet: say nothing rather than warn about a connection that has
  // not been used.
  if (state === 'idle') return '';
  if (state === 'saving') return LEARNER_SAVE_STATES.saving;
  if (state === 'saved') {
    if (!savedAt) return LEARNER_MESSAGES.saved;
    const time = new Date(savedAt);
    const hh = String(time.getHours()).padStart(2, '0');
    const mm = String(time.getMinutes()).padStart(2, '0');
    return `${LEARNER_MESSAGES.saved} (${hh}:${mm})`;
  }
  if (state === 'signed-out') return 'Not saved — sign in to keep this on your other devices';
  return LEARNER_MESSAGES.saveFailed;
}
