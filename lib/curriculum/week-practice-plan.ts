import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { learnerGrammar } from './learner-grammar';
import { learnerVocabularyExercises } from './learner-vocabulary-exercises';
import { termForExercise } from './vocabulary-review-link.mjs';
import { grammarItemFlags, vocabularyItemFlags } from './week-practice.mjs';

/**
 * The two practices on /week/[n], as flat lists the server can count.
 *
 * One shape, built once, used by three callers that must agree:
 *
 *   - the page, to decide which answers to send back and where to start;
 *   - the finish route, to count what was answered (never trusting a count from
 *     the browser) and to know which mistakes deserve a Review card;
 *   - the unit tests, which check the totals the summary shows.
 *
 * The flags are the rules in week-practice.mjs: counted items are the fixed
 * questions in the summary; optional items never affect the score. `key` is
 * only read on the server, to write a Review card's corrected sentence; it is
 * never serialised to the browser by anything that imports this module.
 */

export type PlannedItem = {
  id: string;
  prompt: string;
  optional: boolean;
  counted: boolean;
  /** Server-only: the authored answer, for a Review card. */
  key?: string | string[];
  /** Server-only: authored options so choice cards remain answerable. */
  options?: string[];
  /** Server-only: authored explanation for the Review card. */
  reason?: string;
  /** Server-only: authored step (e.g. Meaning, Choose, Complete, Fix). */
  step?: string;
  /** Server-only: concise authored target-form identifier for learner praise. */
  rule?: string;
  /** Server-only: target form metadata used for retry hints. */
  formBox?: { verb: string; tense: 'past' | 'present'; continuous?: boolean; pattern?: string };
  /** Server-only: the vocabulary term this item practises. */
  term?: string | null;
  /** Server-only: the authored feedback for a fixed vocabulary item. */
  feedback?: string;
  /** Meaning checks and word-order items need different Review prompts. */
  reviewKind?: 'question' | 'sentence' | 'reorder';
  /** An explicitly authored sentence to fix, when the task has more context. */
  reviewPrompt?: string;
  reviewContext?: string;
  /** Typed recall gets a quiet first retry before its answer is revealed. */
  typedRecall?: boolean;
};

export type PlannedStep = { index: number; title: string; items: PlannedItem[] };

export type PracticePlan = { steps: PlannedStep[]; items: PlannedItem[] };

/** Grammar: five learner steps, with the app-marked and Extra items optional. */
export function grammarPlan(week: number): PracticePlan | null {
  const grammar = learnerGrammar(week);
  if (!grammar) return null;
  const bank = details.weeks.find((entry) => entry.number === week)?.grammar.practice.items ?? [];
  const steps = grammar.steps.map((step, index) => ({
    index,
    title: step.title,
    items: step.items.map((item) => {
      const authored = bank.find((entry) => entry.id === item.id);
      return {
        id: item.id,
        prompt: item.prompt,
        ...grammarItemFlags(item),
        key: authored?.key,
        options: Array.isArray(authored?.options) ? [...authored.options] : [],
        reason: authored?.reason,
        rule: authored?.rule,
        formBox: (authored as { formBox?: PlannedItem['formBox'] } | undefined)?.formBox,
        step: item.step,
        // These two questions do not have the usual one-prompt/one-correction
        // shape. Keep the original exercise and teacher bank unchanged, while
        // giving newly created Review cards a clear, answerable task.
        reviewKind: item.step === 'Meaning' ? 'question' as const : item.id === 'W3-L1' ? 'reorder' as const : 'sentence' as const,
        reviewPrompt: item.id === 'W2-F2' ? 'I will visit my parents.' : undefined,
        reviewContext: item.id === 'W2-F2' ? item.prompt : undefined,
      };
    }),
  }));
  return { steps, items: steps.flatMap((step) => step.items) };
}

/**
 * Vocabulary: seven steps, in the component's order. Step 1 is the word cards
 * (no questions), steps 2-6 are the fixed-answer exercises, step 7 is the
 * learner's own sentences.
 */
export function vocabularyPlan(week: number): PracticePlan | null {
  const exercises = learnerVocabularyExercises(week);
  if (!exercises) return null;
  const bankWeek = vocabularyBank.weeks.find((entry) => entry.week === week);
  const termFor = (id: string) => (bankWeek ? termForExercise(bankWeek, id) : null);
  const choices = [...(bankWeek?.chooseVerb ?? []), ...(bankWeek?.wordForms ?? [])];
  const feedbackFor = (id: string) =>
    [...choices, ...(bankWeek?.text.items ?? [])].find((entry) => entry.id === id)?.reason;
  const choiceFor = (id: string) => choices.find((entry) => entry.id === id);
  const choiceKey = (id: string) => {
    const choice = choiceFor(id);
    return choice?.options[choice.answer_index];
  };
  const item = (id: string, prompt: string, index: number): PlannedItem => {
    const choice = choiceFor(id);
    const reason = feedbackFor(id);
    return {
      id,
      prompt,
      ...vocabularyItemFlags(index),
      term: termFor(id),
      // Some verb/word-form questions do not correspond to a vocabulary card.
      // Give a wrong answer its own sentence-repair card instead of guessing a term.
      key: choiceKey(id),
      options: choice ? [...choice.options] : [],
      reason,
      feedback: reason,
      typedRecall: index === 5,
    };
  };

  const definitions: { title: string; items: Omit<PlannedItem, 'optional' | 'counted'>[] }[] = [
    { title: 'Words', items: [] },
    { title: 'Match', items: exercises.match.words.map((word) => ({ id: word.id, prompt: word.word })) },
    { title: 'Complete the text', items: exercises.text.items.map((entry) => ({ id: entry.id, prompt: `Gap ${entry.gap}` })) },
    { title: 'Choose the verb', items: exercises.chooseVerb.map((entry) => ({ id: entry.id, prompt: entry.question })) },
    { title: 'Word forms', items: exercises.wordForms.map((entry) => ({ id: entry.id, prompt: entry.question })) },
    { title: 'Type the word', items: exercises.typeTheWord.items.map((entry) => ({ id: entry.id, prompt: entry.meaning })) },
    { title: 'Your sentences', items: exercises.yourSentence.map((entry) => ({ id: entry.id, prompt: entry.prompt })) },
  ];

  const steps = definitions.map((definition, index) => ({
    index,
    title: definition.title,
    items: definition.items.map((entry) => item(entry.id, entry.prompt, index)),
  }));
  return { steps, items: steps.flatMap((step) => step.items) };
}

export function practicePlan(skill: 'grammar' | 'vocabulary', week: number): PracticePlan | null {
  return skill === 'grammar' ? grammarPlan(week) : vocabularyPlan(week);
}

/** The weeks that have this practice at all. */
export function weeksWithPractice(): number[] {
  return details.weeks.map((entry) => entry.number);
}
