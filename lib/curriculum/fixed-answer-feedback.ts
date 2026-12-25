import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import vocabularyMeanings from './vocabulary-meanings.json';
import { learnerGrammarReason } from './learner-grammar-reasons.mjs';
import { grammarAnswerSentence, grammarApostropheReason, grammarGapHint } from './grammar-marking.mjs';
import { oneRule } from './feedback-lines.mjs';
import { termForExercise } from './vocabulary-review-link.mjs';
import { fullSentenceFor } from './answer-feedback.mjs';
import { fillTypeWordSentence, revealOneLetterHint } from './vocabulary-hint.mjs';
import type { PerfectFormBox } from './form-box';

export type FixedReveal = {
  correctAnswer: string | null;
  correctSentence: string | null;
  /** The learner's own answer placed back into the sentence, for a diff. */
  answerSentence?: string | null;
  reason: string | null;
  whyNot: string | null;
  meaning?: string | null;
  example?: string | null;
  /** The phrase pattern shown with a typed answer, e.g. "have a lot / nothing in common". */
  pattern?: string | null;
  word?: string | null;
  collocation?: string | null;
  hint?: string | null;
  letterHint?: string | null;
  formBox?: PerfectFormBox | null;
};

type GrammarItem = {
  id: string;
  step: string;
  prompt: string;
  options: string[];
  key: string | string[];
  accepted?: string[];
  reason?: string;
  whyNot?: Record<string, string>;
  hint?: string;
  formBox?: PerfectFormBox;
  acceptedWhy?: Record<string, string>;
};

export function grammarItem(week: number, id: string): GrammarItem | null {
  const item = details.weeks
    .find((entry) => entry.number === week)
    ?.grammar.practice.items.find((entry) => entry.id === id) as GrammarItem | undefined;
  return item ?? null;
}

/** The answer, full sentence, reason and chosen-option explanation for one grammar item. */
export function grammarReveal(week: number, id: string, answer: unknown): FixedReveal | null {
  const item = grammarItem(week, id);
  if (!item) return null;
  const correctAnswer = Array.isArray(item.key) ? item.key.join(' ... ') : item.key;
  const correctSentence = fullSentenceFor(item.prompt, item.key);
  const chosen = Array.isArray(answer) ? answer.join(' ... ') : typeof answer === 'string' ? answer : '';
  const apostrophe = grammarApostropheReason(item, answer);
  return {
    correctAnswer,
    correctSentence: correctSentence || correctAnswer,
    answerSentence: grammarAnswerSentence(item, answer),
    ...oneRule(item.id, learnerGrammarReason(item), item.whyNot?.[chosen]),
    ...(apostrophe ? { reason: apostrophe, whyNot: null } : {}),
    hint: apostrophe ? grammarGapHint(item, answer) : item.hint ?? null,
    formBox: item.formBox ?? null,
  };
}

/** The full sentence around one numbered gap in a vocabulary text. */
function sentenceForGap(body: string, gap: number, value: string): string | null {
  const marker = new RegExp(`\\(${gap}\\)\\s*_{2,}`);
  const sentence = String(body ?? '')
    .split(/(?<=[.!?])\s+/)
    .find((part) => marker.test(part));
  if (!sentence) return null;
  return sentence.replace(marker, () => value).replace(/\s+/g, ' ').trim();
}

function definitionFor(week: number, term: string | null): string | null {
  if (!term) return null;
  const definitions = vocabularyMeanings.weeks.find((entry) => entry.week === week)?.definitions ?? [];
  return definitions.find((entry) => entry.target.toLocaleLowerCase('en-GB') === term.toLocaleLowerCase('en-GB'))?.definition ?? null;
}

/** The answer and context for a vocabulary item after its last try. */
export function vocabularyReveal(weekNumber: number, id: string, _answer: unknown): FixedReveal | null {
  const week = vocabularyBank.weeks.find((entry) => entry.week === weekNumber);
  if (!week) return null;
  // Examples are authored over time; an item may not have one yet.
  type WithExample<T> = T & { example?: string; pattern?: string };
  const match = week.match.items.find((entry) => entry.id === id) as WithExample<(typeof week.match.items)[number]> | undefined;
  if (match) {
    return {
      correctAnswer: match.meaning,
      correctSentence: null,
      reason: null,
      whyNot: null,
      meaning: match.meaning,
      example: match.example ?? null,
      word: match.word,
      hint: null,
    };
  }
  const text = week.text.items.find((entry) => entry.id === id) as WithExample<(typeof week.text.items)[number]> | undefined;
  if (text) {
    const term = termForExercise(week, id);
    return {
      correctAnswer: text.key,
      correctSentence: sentenceForGap(week.text.body, text.gap, text.key),
      answerSentence: typeof _answer === 'string' && _answer.trim()
        ? sentenceForGap(week.text.body, text.gap, _answer.trim())
        : null,
      reason: text.reason,
      whyNot: null,
      meaning: definitionFor(weekNumber, term),
      example: text.example ?? null,
      pattern: text.pattern ?? null,
      word: text.key,
      collocation: term,
      hint: null,
    };
  }
  const choice = [...week.chooseVerb, ...week.wordForms].find((entry) => entry.id === id) as
    | WithExample<(typeof week.chooseVerb)[number]>
    | undefined;
  if (choice) {
    const target = choice.options[choice.answer_index];
    return {
      correctAnswer: target,
      correctSentence: fullSentenceFor(choice.question, target),
      reason: choice.reason,
      whyNot: null,
      // A new example sentence (never the exercise sentence), shown after the
      // answer, where one is authored (Vocabulary Exercises, 22 Dec 2026).
      example: choice.example ?? null,
      hint: null,
    };
  }
  const typed = week.typeTheWord.items.find((entry) => entry.id === id) as
    | (WithExample<(typeof week.typeTheWord.items)[number]> & { pattern?: string; sentence?: string; accept?: string[] })
    | undefined;
  if (typed) {
    const term = termForExercise(week, id);
    return {
      correctAnswer: typed.key,
      correctSentence: fillTypeWordSentence(typed),
      // The answer line itself is enough; an extra "The answer is…" would
      // repeat it beside the example and pattern.
      reason: null,
      whyNot: null,
      meaning: definitionFor(weekNumber, term),
      example: typed.example ?? null,
      pattern: typed.pattern ?? null,
      word: typed.key,
      collocation: term,
      hint: typed.hint ?? null,
      letterHint: revealOneLetterHint(typed),
    };
  }
  return null;
}
