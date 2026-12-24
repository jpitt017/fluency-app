'use client';

import { ACTION_BUTTON_CLASS, CHOOSE_FIRST_HINT } from '@/lib/curriculum/week-tasks.mjs';
import { verdictPanelClass, verdictSentence } from '@/lib/curriculum/learner-messages.mjs';
import { useEffect, useId, useRef, useState } from 'react';
import type { LearnerListening, LearnerListeningSupport } from '@/lib/curriculum/learner-week';
import { WordsToKnow, PersonalResponse } from './InputPreparation';
import { useAnsweredCount } from './AnsweredCount';
import OptionCards from './OptionCards';
import PracticeItemPager from './PracticeItemPager';
import { glossCheckScore } from '@/lib/curriculum/week-input-ui.mjs';
import { dedupeHighlights } from '@/lib/curriculum/highlight-dedupe.mjs';
import { GLOSS_CHECK_INSTRUCTION, TRANSCRIPT_INSTRUCTION, WORD_LEGEND_INSTRUCTION } from '@/lib/curriculum/learner-instructions.mjs';
import { SavableText, SaveWordButton, SaveWordHint } from './SaveWords';
import { useFeedbackScroll } from './useFeedbackScroll';

/** Preparation is optional and never blocks playback. */
export function ListeningIntro({ support }: { support: LearnerListeningSupport }) {
  return <section aria-label="Before you listen" className="space-y-4">
    <h3 className="text-lg font-semibold">Before you listen</h3>
    <p className="text-sm leading-6 text-stone-700">{support.before}</p>
    {support.intro.pictureUrl ? (
      <figure data-testid="listening-picture" className="overflow-hidden rounded-xl border border-stone-200">
        {/* eslint-disable-next-line @next/next/no-img-element -- authored remote image */}
        <img src={support.intro.pictureUrl} alt={support.intro.title} className="w-full" />
      </figure>
    ) : null}
    <WordsToKnow words={support.wordsToKnow} />
  </section>;
}

/**
 * One tap-to-open gloss.
 *
 * A real <button>, so mouse, touch, Enter and Space all work with no key
 * handlers of our own; Escape closes it and returns focus to the trigger, and the
 * popup is described to the screen reader through aria-expanded, aria-controls
 * and the popup's own text.
 *
 * The card-word variant opens a short meaning with no Spanish, because the card
 * word is already in the vocabulary step and this is a reminder, not a gloss.
 */
export function TapWord({
  label,
  meaning,
  spanish,
  kind,
  position = null,
}: {
  label: string;
  meaning: string;
  spanish?: string;
  kind: 'gloss' | 'card';
  /** The number of its first word in the text, so it can be saved for Review. */
  position?: number | null;
}) {
  const [open, setOpen] = useState(false);
  const popupId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <span className="relative inline" data-tap-word>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((shown) => !shown)}
        aria-expanded={open}
        aria-controls={popupId}
        // No padding or minimum height: the word sits in the normal line and
        // touches the punctuation after it (task 49 · 7.70).
        className={
          kind === 'gloss'
            ? 'rounded-sm bg-word-new/70 text-left font-semibold leading-[inherit] text-ink underline decoration-amber-600 decoration-dotted underline-offset-2'
            : 'rounded-sm bg-word-known/70 text-left font-semibold leading-[inherit] text-ink underline decoration-emerald-600 decoration-dotted underline-offset-2'
        }
      >
        {label}
      </button>
      {open && (
        <span
          id={popupId}
          role="dialog"
          aria-label={`Meaning of ${label}`}
          className="absolute left-0 top-full z-20 mt-1 block w-64 rounded-xl border border-stone-300 bg-white p-3 text-left text-sm shadow-lg"
        >
          <span className="block text-stone-900">{meaning}</span>
          {spanish && (
            <span lang="es" className="mt-1 block text-stone-600">
              {spanish}
            </span>
          )}
          <SaveWordButton position={position} onOpen={() => setOpen(false)} />
        </span>
      )}
    </span>
  );
}

/** Each part of a text with the place where it starts. */
export function placedSegments<Segment extends { text: string }>(segments: Segment[]): (Segment & { offset: number })[] {
  let offset = 0;
  return segments.map((segment) => {
    const placed = { ...segment, offset };
    offset += segment.text.length;
    return placed;
  });
}

/**
 * The transcript, once it is earned.
 *
 * Free replay: the player above never has a limit, so there is nothing to gate
 * here either. Glosses and card words are highlighted in two colours, and the
 * key below the text names the colours for anyone who cannot see them.
 */
export function Transcript({ support }: { support: LearnerListeningSupport }) {
  const segments = placedSegments(dedupeHighlights(support.transcript ?? []));
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-700">{WORD_LEGEND_INSTRUCTION}</p>
      <SaveWordHint />
      <SavableText text={segments.map((segment) => segment.text).join('')} className="whitespace-pre-line rounded-control border border-line bg-white p-4 text-body">
        {({ words, position }) => segments.map((segment, index) =>
          segment.gloss ? (
            <TapWord
              key={index}
              kind="gloss"
              label={segment.text}
              meaning={support.glosses?.find((gloss) => gloss.tap === segment.gloss)?.meaning ?? ''}
              spanish={support.glosses?.find((gloss) => gloss.tap === segment.gloss)?.es}
              position={position(segment.offset)}
            />
          ) : segment.card ? (
            <TapWord
              key={index}
              kind="card"
              label={segment.text}
              meaning={support.cardWords.find((word) => word.word === segment.card)?.meaning ?? ''}
              position={position(segment.offset)}
            />
          ) : (
            <span key={index}>{words(segment.text, segment.offset)}</span>
          ),
        )}
      </SavableText>
      <TranscriptNoticing task={support.noticing} />
    </div>
  );
}

/** Optional noticing instructions; never marked or saved. */
function TranscriptNoticing({ task }: { task: string }) {
  return <section className="space-y-2" aria-label="Find and underline">
    <h4 className="font-semibold">Find and underline (optional, not marked)</h4>
    <p>{task}</p>
    <p>Choose one phrase and use it in your speaking recording this week.</p>
  </section>;
}

/**
 * The four-item gloss check ("Check four words").
 *
 * One word at a time, large option buttons, one line of feedback after each
 * answer and a short score at the end. Panels stay mounted, so moving between
 * words never loses a mark or its feedback. Marked on the server; the right
 * answer arrives only after an answer has been chosen.
 */
export function GlossCheck({
  week,
  items,
  endpoint = '/api/week/listening/gloss',
  description = 'A short check of four words from the transcript. It is not part of the listening task, so you can stop at any point.',
}: {
  week: number;
  items: { id: string; stem: string; options: string[] }[];
  endpoint?: string;
  description?: string;
}) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Record<string, { correct: boolean; answer: string; feedback: string }>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const feedbackRefs = useRef(new Map<string, HTMLDivElement>());
  const scrollRequestedId = useRef<string | null>(null);
  const { scrollFeedbackIntoView } = useFeedbackScroll();

  useEffect(() => {
    const id = scrollRequestedId.current;
    if (!id || !result[id]) return;
    scrollRequestedId.current = null;
    const element = feedbackRefs.current.get(id);
    if (element) scrollFeedbackIntoView({ current: element });
  }, [result, scrollFeedbackIntoView]);

  async function check(id: string) {
    setError('');
    setBusy(id);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, itemId: id, answer: choice[id] }),
      });
      const data = (await response.json()) as {
        correct: boolean;
        answer: string;
        feedback: string;
        error?: string;
      };
      if (!response.ok) {
        console.error('[listening-support] check failed:', data.error ?? response.status);
        setError(data.error || 'We could not check your answer. Please try again.');
        return;
      }
      scrollRequestedId.current = id;
      setResult((previous) => ({ ...previous, [id]: data }));
    } catch (err) {
      console.error('[listening-support] check failed:', err);
      setError('We could not check your answer. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  const markedCount = Object.keys(result).length;
  const correctCount = Object.values(result).filter((entry) => entry.correct).length;
  const pages = items.map((item) => {
    const marked = result[item.id];
    return {
      id: item.id,
      content: (
        <div data-answer-item>
          <div>
            <p id={`${item.id}-stem`} className="mb-3 text-body font-semibold">{item.stem}</p>
            <OptionCards
              name={item.id}
              options={item.options}
              value={choice[item.id] ?? ''}
              labelledBy={`${item.id}-stem`}
              disabled={busy === item.id || Boolean(marked)}
              result={marked ? { correct: marked.correct, correctAnswer: marked.answer } : null}
              onChange={(option) => setChoice((previous) => ({ ...previous, [item.id]: option }))}
            />
          </div>
          <button
            type="button"
            disabled={!choice[item.id] || busy === item.id || Boolean(marked)}
            onClick={() => check(item.id)}
            className={`mt-3 ${ACTION_BUTTON_CLASS}`}
          >
            {busy === item.id ? 'Checking…' : 'Check'}
          </button>
          {!choice[item.id] && <span className="ml-3 text-small text-ink-soft">{CHOOSE_FIRST_HINT}</span>}
          {marked && (
            <div ref={(element) => { if (element) feedbackRefs.current.set(item.id, element); else feedbackRefs.current.delete(item.id); }} role="status" data-verdict={marked.correct ? 'correct' : 'not-quite'} className={`mt-3 space-y-1 ${verdictPanelClass(marked.correct ? 'correct' : 'wrong')}`}>
              <strong>{marked.correct ? verdictSentence('correct') : `${verdictSentence('wrong')} The answer is "${marked.answer}".`}</strong>{' '}
              {marked.feedback}
            </div>
          )}
        </div>
      ),
    };
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-600">{description}</p>
      <PracticeItemPager
        label="Check four words"
        unit="Word"
        nextLabel="Next"
        showPrevious={false}
        items={pages}
        initiallyAnswered={{}}
      />
      {items.length > 0 && markedCount === items.length && (
        <p role="status" className="rounded-xl bg-indigo-50 p-4 font-semibold text-indigo-950">
          {glossCheckScore(correctCount, items.length)}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Everything above the player: the topic intro, the prediction and the two key
 * words. Always shown, signed in or not -- it is preparation, not a reward.
 */
export function ListeningBeforePlayer({ support }: { support: LearnerListeningSupport | null }) {
  if (!support) return null;
  return <ListeningIntro support={support} />;
}

/**
 * Everything below the questions: the transcript gate, then "Go further".
 *
 * The transcript appears only once `listening.support.transcript` has been sent,
 * which the server only does after every listening question has a saved answer.
 * Until then the learner sees how many are left and a link to them, not a
 * disabled copy of the text.
 */
export function ListeningAfterQuestions({
  week,
  listening,
  signedIn,
  reflectionSupported,
  initialReflection,
}: {
  week: number;
  listening: LearnerListening;
  signedIn: boolean;
  reflectionSupported: boolean;
  initialReflection: string;
}) {
  const { support, total, transcriptUnlocked } = listening;
  const answered = useAnsweredCount(listening.answered);
  if (!support) return null;

  return (
    <div className="space-y-8">
      <PersonalResponse
        key={`${week}:listening-reflection`}
        week={week}
        skill="listen"
        prompt={support.after}
        signedIn={signedIn}
        supported={reflectionSupported}
        initialResponse={initialReflection}
      />
      <section aria-labelledby="transcript-heading" className="space-y-3">
        <h3 id="transcript-heading" className="text-lg font-semibold">
          Transcript
        </h3>
        {transcriptUnlocked ? (
          <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950">
            Your transcript is open. Read it below in <em>Go further</em>, as often as you like.
          </p>
        ) : (
          <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-700">
            Answer the listening questions first, then the transcript appears here. You have answered{' '}
            <strong>
              {answered} of {total}
            </strong>
            .{' '}
            <a href="#listening-questions" className="text-indigo-700 underline">
              Go to the questions
            </a>
          </p>
        )}
      </section>

      <details className="rounded-xl border border-stone-200 p-5">
        <summary className="cursor-pointer text-lg font-semibold">Go further (3–4 min)</summary>
        <div className="mt-4 space-y-6">
          {transcriptUnlocked && <p className="text-sm text-stone-600">{TRANSCRIPT_INSTRUCTION}</p>}
          {transcriptUnlocked ? (
            <>
              <Transcript support={support} />
              <section aria-labelledby="gloss-check-heading" className="space-y-3">
                <h3 id="gloss-check-heading" className="text-lg font-semibold">
                  Check four words
                </h3>
                <GlossCheck week={week} items={support.glossCheck ?? []} description={GLOSS_CHECK_INSTRUCTION} />
              </section>
            </>
          ) : (
            <p className="text-sm text-stone-700">
              The transcript and the gloss check open once you have answered the listening questions.
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
