'use client';

import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { DAILY_LIMIT_TEXT } from '@/lib/b1b2/usage-messages.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { isWord, nameTokens, sentenceOf, sentenceRanges, textTokens, type TextToken } from '@/lib/curriculum/word-text.mjs';
import type { OnTheWayReason, SavedWord, SavedWordsState, SaveRefusal, WordProblem } from '@/lib/curriculum/saved-words.mjs';

/** Mirrors the database setting, like EXTRA_WORDS_A_WEEK. */
const SAVED_A_WEEK = 5;
const REPORT_REASONS = ['The meaning is wrong', 'The Spanish is wrong', "I don't understand it"];

type Tapped = { position: number; word: string; sentence: string; name: boolean };
type Reply = {
  supported?: boolean; word?: SavedWord | null; refused?: SaveRefusal | null; problem?: WordProblem | null;
  term?: string | null; locked?: boolean; count?: number; removed?: boolean;
};
type SaveWordsValue = { signedIn: boolean; openAt: number | null; open: (tapped: Tapped, from: HTMLElement) => void };

const SaveWordsContext = createContext<SaveWordsValue | null>(null);

async function send(body: Record<string, unknown>): Promise<Reply | null> {
  try {
    const response = await fetch('/api/week/saved-words', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: browserDeletionGeneration() },
      body: JSON.stringify(body),
    });
    return response.ok ? await response.json() as Reply : null;
  } catch {
    return null;
  }
}

/**
 * "Tap a word to save it for Review" (task 49 · Phase 6). One provider per
 * reading or listening task keeps the saved words and the panel, so changing
 * step loses nothing. Without `initial.supported` (0109 is not live) the texts
 * stay exactly as they were.
 */
export function SaveWordsProvider({ week, skill, signedIn, finished, initial, children }: {
  week: number; skill: 'reading' | 'listening'; signedIn: boolean;
  /** Every question of this text is answered and saved. */
  finished: boolean;
  initial: SavedWordsState; children: ReactNode;
}) {
  const [words, setWords] = useState(initial.words);
  const [count, setCount] = useState(initial.count);
  const [tapped, setTapped] = useState<Tapped | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const filling = useRef(false);

  const keep = useCallback((word: SavedWord) => setWords((list) => [word, ...list.filter((item) => item.id !== word.id)]), []);
  const drop = useCallback((id: string) => setWords((list) => list.filter((item) => item.id !== id)), []);

  // Words saved before the questions were finished get their meaning now, once
  // each. A word that was already tried waits for the learner to ask again.
  useEffect(() => {
    if (!finished || !signedIn || filling.current) return;
    filling.current = true;
    void (async () => {
      for (const word of initial.words.filter((item) => !item.meaning && !item.tried)) {
        const result = await send({ action: 'meaning', id: word.id });
        if (result?.word) keep(result.word);
        else if (result?.problem === 'name' || result?.problem === 'in_review' || result?.problem === 'practice') drop(word.id);
        else if (result?.problem) keep({ ...word, tried: true });
        if (typeof result?.count === 'number') setCount(result.count);
      }
    })();
  }, [finished, signedIn, initial.words, keep, drop]);

  const open = useCallback((next: Tapped, from: HTMLElement) => { opener.current = from; setTapped(next); }, []);
  const close = useCallback(() => {
    setTapped(null);
    opener.current?.focus({ preventScroll: true });
  }, []);
  const value = useMemo(() => ({ signedIn, openAt: tapped?.position ?? null, open }), [signedIn, tapped, open]);

  if (!initial.supported) return <>{children}</>;
  return (
    <SaveWordsContext.Provider value={value}>
      {children}
      {tapped && <SaveWordPanel
        key={tapped.position} week={week} skill={skill} signedIn={signedIn} tapped={tapped} count={count} opener={opener}
        saved={words.find((word) => word.start !== null && word.end !== null && word.start <= tapped.position && tapped.position <= word.end) ?? null}
        onTheWay={initial.onTheWay.find((word) => word.start <= tapped.position && tapped.position <= word.end) ?? null}
        onKeep={keep} onDrop={drop} onCount={setCount} onClose={close}
      />}
    </SaveWordsContext.Provider>
  );
}

/** Above a text, and only when the learner can save. */
export function SaveWordHint() {
  const context = useContext(SaveWordsContext);
  if (!context?.signedIn) return null;
  return <p data-testid="save-word-hint" className="text-small text-ink-soft">Tap a word to save it for Review.
    <span className="sr-only"> With a keyboard, go to the text with Tab, choose a word with the left and right arrow keys, and press Enter.</span>
  </p>;
}

/**
 * The text itself. Words are not buttons: a screen reader reads the passage as
 * a passage. One word is in the Tab order and the arrow keys move between them.
 */
export function SavableText({ text, className, children }: { text: string; className: string; children: (parts: SavableParts) => ReactNode }) {
  const context = useContext(SaveWordsContext);
  const tokens = useMemo(() => textTokens(text), [text]);
  const names = useMemo(() => nameTokens(text), [text]);
  /** The words that can be tapped: not a number, and not a speaker's name. */
  const savable = useMemo(() => {
    const ranges = sentenceRanges(text);
    return new Set(tokens.filter((token) => isWord(token) && ranges.some((range) => token.start >= range.start && token.end <= range.end)).map((token) => token.index));
  }, [text, tokens]);

  const openWord = (element: HTMLElement) => {
    const token = tokens[Number(element.dataset.word)];
    if (token) context?.open({ position: token.index, word: token.text, sentence: sentenceOf(text, token), name: names.has(token.index) },
      // The small meaning box closes, so focus goes back to its word.
      element.closest('[data-tap-word]')?.querySelector<HTMLElement>('button') ?? element);
  };
  const wordOf = (event: { target: EventTarget }) => (event.target as HTMLElement).closest<HTMLElement>('[data-word]');

  function onClick(event: MouseEvent<HTMLElement>) {
    const word = wordOf(event);
    // Selecting text to copy it is not a tap on a word.
    if (word && window.getSelection()?.isCollapsed !== false) openWord(word);
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const word = wordOf(event);
    if (!word || word.tagName === 'BUTTON') return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openWord(word); }
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('span[data-word]')];
    all[all.indexOf(word) + (event.key === 'ArrowRight' ? 1 : -1)]?.focus();
  }

  const parts: SavableParts = {
    words: (part, offset) => context
      ? <Words part={part} offset={offset} tokens={tokens} text={text} openAt={context.openAt} savable={savable} />
      : part,
    position: (offset) => tokens.find((token) => token.end > offset)?.index ?? null,
  };
  return <div className={className} onClick={context ? onClick : undefined} onKeyDown={context ? onKeyDown : undefined} data-savable={context ? '' : undefined}>{children(parts)}</div>;
}

export type SavableParts = {
  /** A plain part of the text that starts at `offset`, with its words tappable. */
  words: (part: string, offset: number) => ReactNode;
  /** The number of the word at `offset`. */
  position: (offset: number) => number | null;
};

function Words({ part, offset, tokens, text, openAt, savable }: { part: string; offset: number; tokens: TextToken[]; text: string; openAt: number | null; savable: Set<number> }) {
  const out: ReactNode[] = [];
  const [firstWord] = savable;
  let at = offset;
  const end = offset + part.length;
  for (const token of tokens) {
    if (token.end <= offset) continue;
    if (token.start >= end) break;
    const from = Math.max(token.start, offset);
    const to = Math.min(token.end, end);
    if (from > at) out.push(text.slice(at, from));
    out.push(savable.has(token.index)
      ? <span key={`${token.index}:${from}`} data-word={token.index} tabIndex={token.index === firstWord ? 0 : -1}
          className={`cursor-pointer rounded-sm ${openAt === token.index ? 'bg-primary-soft outline outline-2 outline-primary' : ''}`}>{text.slice(from, to)}</span>
      : text.slice(from, to));
    at = to;
  }
  if (at < end) out.push(text.slice(at, end));
  return <>{out}</>;
}

/** "Save word" inside the small box that shows an amber or green word's meaning. */
export function SaveWordButton({ position, onOpen }: { position: number | null; onOpen: () => void }) {
  const context = useContext(SaveWordsContext);
  if (!context || position === null) return null;
  // The click reaches SavableText, which reads the word number from here.
  return <button type="button" data-word={position} onClick={onOpen} className="mt-1 flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">Save word</button>;
}

const PROBLEMS: Record<WordProblem, string> = {
  failed: "We couldn't get the meaning. Your word and its sentence are saved.",
  busy: 'We are still finding the meaning. Please try again in two minutes.',
  allowance: `${DAILY_LIMIT_TEXT} Your word and its sentence are saved.`,
  name: "You can't save the names of people and places.",
  in_review: '',
  practice: '',
};

/** When a word that needs no saved place goes into Review. */
function onTheWayText(reason: Exclude<OnTheWayReason, 'keep'>, term: string, week: number): ReactNode {
  if (reason === 'in_review') return `“${term}” is already in Review.`;
  if (reason === 'next_week') return `“${term}” will go into Review next week. ${NO_PLACE}`;
  if (reason === 'finish') return `“${term}” is one of the Words to know for this text. It goes into Review when you finish the questions and see your score. ${NO_PLACE}`;
  return <>“{term}” is a course word. It goes into Review when you answer its question in <Link href={`/week/${week}/vocabulary`} className="font-semibold text-primary underline underline-offset-2">Week {week} Vocabulary</Link>. {NO_PLACE}</>;
}

function SaveWordPanel({ week, skill, signedIn, tapped, saved, onTheWay, count, opener, onKeep, onDrop, onCount, onClose }: {
  week: number; skill: 'reading' | 'listening'; signedIn: boolean; tapped: Tapped; saved: SavedWord | null; count: number;
  onTheWay: { term: string; reason: OnTheWayReason } | null;
  opener: { current: HTMLElement | null };
  onKeep: (word: SavedWord) => void; onDrop: (id: string) => void; onCount: (count: number) => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState<'save' | 'meaning' | 'remove' | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState<ReactNode>('');
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);
  /** Saving is no use for this word (a name, already in Review, …). */
  const [stopped, setStopped] = useState(false);
  const panel = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLParagraphElement | null>(null);
  const removed = useRef(false);
  const savedId = saved?.id;
  const hasMeaning = Boolean(saved?.meaning);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    // Keep the tapped word in view above the panel on a phone, also when the
    // panel grows after saving. It never scrolls when the word can be seen.
    const section = panel.current;
    if (!section) return;
    const observer = new ResizeObserver(() => {
      const word = opener.current?.getBoundingClientRect();
      const top = section.getBoundingClientRect().top;
      if (word && word.top < window.innerHeight && word.bottom > top - 12) window.scrollBy({ top: word.bottom - top + 48 });
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [opener]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const stop = useCallback((reason: SaveRefusal | WordProblem, term?: string | null) => {
    setStopped(true);
    setNotice(reason === 'in_review' || reason === 'practice' || reason === 'finish' || reason === 'next_week' ? onTheWayText(reason, term ?? '', week)
      : reason === 'reported' ? `You reported the card for “${term}”, so it can't go into Review again.`
      : reason === 'limit' ? limitText : PROBLEMS.name);
  }, [week]);

  const findMeaning = useCallback(async (id: string) => {
    setBusy('meaning');
    setNotice('');
    const result = await send({ action: 'meaning', id });
    setBusy(null);
    if (removed.current) return;
    if (typeof result?.count === 'number') onCount(result.count);
    if (result?.locked) setLocked(true);
    if (result?.word) onKeep(result.word);
    if (result?.problem === 'name' || result?.problem === 'in_review' || result?.problem === 'practice') { onDrop(id); stop(result.problem, result.term); }
    else if (!result || result.problem) setNotice(PROBLEMS[result?.problem ?? 'failed']);
  }, [onCount, onDrop, onKeep, stop]);

  // A word saved earlier: its meaning may have been stored since. This only
  // reads; a new AI request needs the learner's tap.
  useEffect(() => {
    if (!savedId || hasMeaning || justSaved) return;
    let active = true;
    void send({ action: 'look', id: savedId }).then((result) => {
      if (!active || !result) return;
      setLocked(Boolean(result.locked));
      if (result.word?.meaning) onKeep(result.word);
    });
    return () => { active = false; };
  }, [savedId, hasMeaning, justSaved, onKeep]);

  async function save() {
    if (busy) return;
    setBusy('save');
    setError('');
    const result = await send({ action: 'save', week, skill, position: tapped.position });
    setBusy(null);
    if (!result?.supported) { setError(LEARNER_MESSAGES.saveFailed); return; }
    if (typeof result.count === 'number') onCount(result.count);
    if (result.refused) { stop(result.refused, result.term); return; }
    if (!result.word) { setError(LEARNER_MESSAGES.saveFailed); return; }
    setJustSaved(true);
    setLocked(Boolean(result.locked));
    onKeep(result.word);
    if (!result.word.meaning && !result.locked) await findMeaning(result.word.id);
  }

  async function undo() {
    if (!saved || busy === 'remove') return;
    removed.current = true;
    setBusy('remove');
    setError('');
    const result = await send({ action: 'remove', id: saved.id });
    setBusy(null);
    removed.current = false;
    if (!result?.supported) { setError(LEARNER_MESSAGES.saveFailed); return; }
    if (typeof result.count === 'number') onCount(result.count);
    onDrop(saved.id);
    setJustSaved(false);
    setReporting(false);
    setNotice('');
  }

  async function report(reason: string) {
    if (!saved) return;
    setError('');
    try {
      const response = await fetch('/api/review/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: browserDeletionGeneration() },
        body: JSON.stringify({ cardId: saved.id, cardType: 'extra', reason }),
      });
      if (!response.ok) throw new Error(String(response.status));
      onDrop(saved.id);
      setStopped(true);
      setReporting(false);
      setNotice('Thank you. A teacher will check this card. It is out of your Review.');
    } catch {
      setError(LEARNER_MESSAGES.saveFailed);
    }
  }

  // A word that reaches Review by itself uses none of the five places.
  const free = !saved && onTheWay?.reason === 'keep';
  const coming = !saved && !stopped && onTheWay && onTheWay.reason !== 'keep' ? onTheWay : null;
  const full = !saved && !free && count >= SAVED_A_WEEK;
  const title = saved?.term ?? (coming || free ? onTheWay?.term : null) ?? tapped.word;
  return (
    <section ref={panel} role="dialog" aria-label={`Save “${title}”`} data-testid="save-word-panel"
      className="fixed inset-x-0 bottom-0 z-40 max-h-[80dvh] overflow-y-auto rounded-t-card border-t border-line-strong bg-white p-4 shadow-lg sm:bottom-4 sm:left-auto sm:right-4 sm:w-96 sm:rounded-card sm:border">
      <div className="space-y-3">
        <p ref={heading} tabIndex={-1} className="break-words text-subheading font-semibold outline-none">{title}</p>
        {!signedIn ? (
          <p className="text-body"><Link href={`/login?next=/week/${week}/${skill}`} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">Sign in to save words</Link></p>
        ) : tapped.name && !saved ? (
          <p className="text-body">{PROBLEMS.name}</p>
        ) : (
          <>
            <p className="text-body text-ink-soft">“{saved?.sentence || tapped.sentence}”</p>
            {coming && coming.reason !== 'keep' && <p data-testid="word-on-the-way" className="rounded-control bg-success-soft px-3 py-2 text-body">{onTheWayText(coming.reason, coming.term, week)}</p>}
            {!saved && !stopped && !coming && <p className="text-small text-ink-soft">{full ? limitText : free ? `This is one of the Words to know for this text. ${NO_PLACE}` : `Save this word to practise it in Review. You have saved ${count} of ${SAVED_A_WEEK} words this week.`}</p>}
            {saved && <p role="status" className="text-small font-semibold text-success">{LEARNER_MESSAGES.saved}</p>}
            {saved?.status === 'waiting' && <p className="text-small text-ink-soft">You&apos;ve used this week&apos;s places for extra words. This word will go into Review next week.</p>}
            {saved?.meaning && <>
              <div className="rounded-control border border-line p-3">
                <p className="text-body">{saved.meaning}</p>
                {saved.es && <p lang="es" className="text-body text-ink-soft">{saved.es}</p>}
                {saved.ai && <p className="mt-2 inline-block rounded-full bg-primary-soft px-2.5 py-0.5 text-small font-semibold text-primary">Made with AI</p>}
              </div>
              {reporting ? (
                <div className="space-y-2">
                  <p className="text-small font-semibold">What is wrong with this card? It will leave your Review, and a teacher will check it.</p>
                  <div className="flex flex-wrap gap-2">
                    {REPORT_REASONS.map((reason) => <button key={reason} type="button" onClick={() => void report(reason)} className="min-h-11 rounded-control border border-line-strong px-3 text-small">{reason}</button>)}
                  </div>
                </div>
              ) : <button type="button" onClick={() => setReporting(true)} className="min-h-11 text-small text-ink-soft underline underline-offset-2">Report this card</button>}
            </>}
            {saved && !saved.meaning && (locked
              ? <p className="rounded-control bg-success-soft px-3 py-2 text-body">You&apos;ll see the meaning when you finish the questions.</p>
              : busy === 'meaning'
                ? <p role="status" className="text-body text-ink-soft">Finding the meaning…</p>
                : <button type="button" onClick={() => void findMeaning(saved.id)} className="min-h-11 text-body font-semibold text-primary underline underline-offset-2">Get the meaning</button>)}
            {notice && <p role="status" className="text-body">{notice}</p>}
          </>
        )}
        {error && <p role="alert" className="text-small text-error">{error}</p>}
        <div className={ACTION_ROW_CLASS}>
          {signedIn && !tapped.name && !saved && !stopped && !coming && !full && <button type="button" disabled={busy !== null} onClick={() => void save()} className={ACTION_BUTTON_CLASS}>{busy === 'save' ? 'Saving…' : 'Save word'}</button>}
          <button type="button" onClick={onClose} className={SECONDARY_ACTION_BUTTON_CLASS}>Close</button>
          {saved && <button type="button" disabled={busy === 'remove'} onClick={() => void undo()} className={SECONDARY_ACTION_BUTTON_CLASS}>{justSaved ? 'Undo' : 'Remove word'}</button>}
        </div>
      </div>
    </section>
  );
}

const NO_PLACE = `It doesn't use one of your ${SAVED_A_WEEK} saved words.`;
const limitText = `You've saved ${SAVED_A_WEEK} words this week, which is the limit. You can save more next week.`;
