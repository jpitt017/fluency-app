'use client';

import type { ReactNode } from 'react';
import { useAnsweredCount } from './AnsweredCount';
import { WordsToKnow, PersonalResponse } from './InputPreparation';
import { GlossCheck, placedSegments, TapWord } from '@/components/b1b2/ListeningSupport';
import { SavableText, SaveWordHint } from '@/components/b1b2/SaveWords';
import type { LearnerReadingSupport, LearnerReading } from '@/lib/curriculum/learner-week';
import { GLOSS_CHECK_INSTRUCTION, WORD_LEGEND_INSTRUCTION } from '@/lib/curriculum/learner-instructions.mjs';
import { dedupeHighlights } from '@/lib/curriculum/highlight-dedupe.mjs';
import {
  READING_TEXT_INNER_CLASS,
  READING_TEXT_PANEL_CLASS,
} from '@/lib/curriculum/week-input-ui.mjs';

/** Optional preparation, shown before the passage in every authored week. */
export function ReadingBeforeQuestions({ support }: { support: LearnerReadingSupport | null }) {
  if (!support) return null;
  return <div className="space-y-4">
    <section aria-label="Before you read">
      <h3 className="text-lg font-semibold">Before you read</h3>
      <p className="mt-2 text-sm leading-6 text-stone-700">{support.before}</p>
    </section>
    <WordsToKnow words={support.wordsToKnow} />
  </div>;
}

/**
 * Reading layout: the passage and the questions.
 *
 * The passage is rendered once, in the page, on every screen. On a computer CSS
 * turns it into the sticky left column beside the questions. On a phone it is
 * an ordinary card between "Words to know" and the questions, so it is always
 * there when the learner scrolls. It used to live in a fixed overlay that only a
 * floating button could open, and that button was rendered only while the
 * question column was on screen — so a learner who arrived at the top of the
 * reading task had no reading text on the page and no control to ask for it.
 *
 * Nothing here can hide the text: no display, max-height, overflow or overlay
 * rule applies to the panel on a narrow screen.
 */
export function ReadingPracticeLayout({ text, questions }: { text: ReactNode; questions: ReactNode }) {
  return (
      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <section
          aria-label="Reading text"
          data-testid="reading-text-panel"
          className={READING_TEXT_PANEL_CLASS}
        >
          <div className={READING_TEXT_INNER_CLASS}>
            {/* The heading is visible on a phone: a hidden one made the panel
                look empty below the fold. The legend comes from the shared
                instruction catalogue so reading and listening agree. */}
            <h3 className="text-lg font-semibold lg:sr-only">Reading text</h3>
            <div className="mt-2 space-y-3 lg:mt-0">{text}</div>
            <p className="mt-3 text-sm text-stone-600">{WORD_LEGEND_INSTRUCTION}</p>
          </div>
        </section>
        <div className="min-w-0" data-testid="reading-question-column">
          {questions}
        </div>
      </div>
  );
}

export function ReadingText({ support }: { support: LearnerReadingSupport | null }) {
  if (!support) return null;
  const glossByWord = new Map(support.glosses.map((gloss) => [gloss.tap.toLowerCase(), gloss]));
  const cardByWord = new Map(support.cardWords.map((card) => [card.word.toLowerCase(), card]));
  const text = placedSegments(dedupeHighlights(support.text));
  return (<>
    <SaveWordHint />
    <SavableText text={text.map((segment) => segment.text).join('')} className="whitespace-pre-line text-body">
      {({ words, position }) => text.map((segment, index) => {
        const wrap = (node: ReactNode) => segment.known
          ? <u key={index} className="underline-offset-4" data-word-to-know>{node}</u>
          : <span key={index}>{node}</span>;
        if (segment.gloss) {
          const gloss = glossByWord.get(segment.gloss.toLowerCase());
          return wrap(<TapWord kind="gloss" label={segment.text} meaning={gloss?.meaning ?? ''} spanish={gloss?.es} position={position(segment.offset)} />);
        }
        if (segment.card) {
          const card = cardByWord.get(segment.card.toLowerCase());
          if (card?.meaning) return wrap(<TapWord kind="card" label={segment.text} meaning={card.meaning} position={position(segment.offset)} />);
          return wrap(<span className="rounded-sm bg-word-known/70 font-semibold underline decoration-emerald-500 decoration-dotted underline-offset-2">{words(segment.text, segment.offset)}</span>);
        }
        return wrap(words(segment.text, segment.offset));
      })}
    </SavableText>
  </>);
}

export function ReadingAfterQuestions({
  week,
  reading,
  signedIn,
  reflectionSupported,
  initialReflection,
}: {
  week: number;
  reading: LearnerReading;
  signedIn: boolean;
  reflectionSupported: boolean;
  initialReflection: string;
}) {
  const support = reading.support;
  const answered = useAnsweredCount(reading.answered);
  if (!support) return null;
  return (
    <div className="space-y-5">
    <PersonalResponse
      key={`${week}:reading-reflection`}
      week={week}
      skill="read"
      prompt={support.after}
      notice={support.noticeForTask}
      signedIn={signedIn}
      supported={reflectionSupported}
      initialResponse={initialReflection}
    />
    <details className="rounded-xl border border-stone-200 p-5">
      <summary className="cursor-pointer text-lg font-semibold">Go further (2–3 min)</summary>
      <div className="mt-4 space-y-4">
        <p className="text-sm text-stone-600">{GLOSS_CHECK_INSTRUCTION}</p>
        {reading.questionsAnswered ? (
          <>
            <p className="text-sm text-emerald-900">Your reading answers are saved. Card-word meanings are now open in the text.</p>
            <section aria-labelledby="reading-gloss-check-heading" className="space-y-3">
              <h3 id="reading-gloss-check-heading" className="text-lg font-semibold">Check four words</h3>
              <GlossCheck
                week={week}
                items={support.glossCheck ?? []}
                endpoint="/api/week/reading/gloss"
                description=""
              />
            </section>
          </>
        ) : (
          <p className="text-sm text-stone-700">Answer the reading questions first to open the card-word meanings and gloss check. You have answered <strong>{answered} of {reading.total}</strong>. <a href="#reading-questions" className="text-indigo-700 underline">Go to the questions</a></p>
        )}
      </div>
    </details>
    </div>
  );
}
