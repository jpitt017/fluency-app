'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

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

type LocalDraft = { text: string; planNotes: string[]; updatedAt: string };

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
  const [text, setText] = useState(() => {
    const restored = pickNewestDraft(initialDraft, readLocalDraft(focus, weekNumber));
    return restored.text;
  });
  const [planNotes, setPlanNotes] = useState<string[]>(() => {
    const restored = pickNewestDraft(initialDraft, readLocalDraft(focus, weekNumber));
    return restored.planNotes;
  });
  // "Saved ✓" must mean the server has it, so a signed-in learner with no saved
  // draft yet starts at 'idle' ("Not saved yet — check your connection") rather
  // than claiming a save that has not happened. A draft the server already
  // loaded is genuinely saved.
  const [state, setState] = useState<SaveState>(
    signedIn ? (initialDraft ? 'saved' : 'idle') : 'signed-out',
  );
  const [savedAt, setSavedAt] = useState<string | null>(initialDraft?.updatedAt ?? null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ text, planNotes });
  const dirty = useRef(false);

  const push = useCallback(async (nextText: string, nextNotes: string[]) => {
    if (!signedIn) {
      setState('signed-out');
      return;
    }
    setState('saving');
    try {
      const response = await fetch('/api/writing/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: nextText, planNotes: nextNotes, weekNumber, source: focus }),
      });
      if (response.ok) {
        const data = (await response.json().catch(() => null)) as { updatedAt?: string } | null;
        dirty.current = false;
        setState('saved');
        setSavedAt(data?.updatedAt ?? new Date().toISOString());
        return;
      }
      // 401 means the session ended: treat as signed out, and keep the local copy.
      setState(response.status === 401 ? 'signed-out' : 'offline');
    } catch {
      setState('offline');
    }
  }, [focus, signedIn, weekNumber]);

  // Keep the retry closure pointing at the newest words without touching a ref
  // during render.
  useEffect(() => {
    latest.current = { text, planNotes };
  }, [text, planNotes]);

  // Persist locally on every change; debounce the server write.
  useEffect(() => {
    const draft = { text, planNotes, updatedAt: new Date().toISOString() };
    writeLocalDraft(focus, weekNumber, draft);
    if (!text.trim() && planNotes.every((note) => !note.trim())) return;
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void push(latest.current.text, latest.current.planNotes);
    }, SAVE_DELAY_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, planNotes]);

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

  /** Called once the text became a submitted version on the server. */
  const markSubmitted = useCallback(() => {
    dirty.current = false;
    clearLocalDraft(focus, weekNumber);
    setState(signedIn ? 'saved' : 'signed-out');
    setSavedAt(new Date().toISOString());
  }, [focus, signedIn, weekNumber]);

  return { text, setText, planNotes, setPlanNotes, state, savedAt, markSubmitted, push };
}

export function saveLabel(state: SaveState, savedAt: string | null): string {
  // Nothing typed yet: say nothing rather than warn about a connection that has
  // not been used.
  if (state === 'idle') return '';
  if (state === 'saving') return 'Saving…';
  if (state === 'saved') {
    if (!savedAt) return 'Saved ✓';
    const time = new Date(savedAt);
    const hh = String(time.getHours()).padStart(2, '0');
    const mm = String(time.getMinutes()).padStart(2, '0');
    return `Saved ✓ (${hh}:${mm})`;
  }
  if (state === 'signed-out') return 'Not saved — sign in to keep this on your other devices';
  return 'Not saved yet — check your connection';
}
