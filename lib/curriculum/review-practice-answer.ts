import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabPractice from '../../supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json';
import { expandGapAttempt } from './review-card-enrichment.mjs';
import { judgeOpenAnswer } from './open-answer-check';
import { answersEquivalent } from '../b1b2/contractions.mjs';
import { fullSentenceFor } from './answer-feedback.mjs';
import { needsOpenCheck, openAnswerNotice, otherAnswerMessage, type OpenAnswerNotice, type OpenItem } from './open-answer.mjs';

export type ReviewPracticeResult = {
  correct: boolean;
  nearly: boolean;
  feedback: string;
  correctSentence: string;
  /** A fixed one-word gap: another good word may fit, so it is not called a mistake. */
  fixedWord?: boolean;
};

export type ReviewPracticeAnswer =
  | { result: ReviewPracticeResult | { notice: OpenAnswerNotice }; headers?: Record<string, string> }
  | { response: Response };

const items = new Map<string, OpenItem>(
  details.weeks.flatMap((week) => week.grammar.practice.items as OpenItem[]).map((item) => [item.id, item]),
);
const vocabGaps = new Map(vocabPractice.items.filter((item) => !item.options.length).map((item) => [item.id, item]));
/** Gaps that say "(1 word)": they practise one word and keep it as the only answer. */
const oneWordGaps = new Map(
  vocabPractice.items.filter((item) => item.prompt.includes('(1 word)')).map((item) => [item.id, item.key]),
);

/**
 * The last word on one extra-practice answer in Review. `marked` is the mark
 * from the word rules; only a "wrong" that they cannot prove is looked at
 * again: a whole sentence goes to the shared AI check, and a "(1 word)" gap
 * says which word it practises. Nothing is saved.
 */
export async function reviewPracticeAnswer({
  client, itemId, answer, marked, again,
}: {
  client: SupabaseClient;
  itemId: string;
  answer: string;
  marked: ReviewPracticeResult;
  /** The learner already got "This is correct English, but…" for this item. */
  again: boolean;
}): Promise<ReviewPracticeAnswer> {
  if (marked.correct) {
    // The saved reason explains our form ("Past simple of break is broke"), so
    // another correct form does not get it.
    const gap = vocabGaps.get(itemId);
    const ours = !gap || [gap.key, fullSentenceFor(gap.prompt, gap.key)].some((text) => answersEquivalent(answer, text));
    return { result: ours ? marked : { ...marked, feedback: 'That is right.' } };
  }
  const key = oneWordGaps.get(itemId);
  if (key) {
    return { result: { ...marked, fixedWord: true, feedback: `The word we practise here is: ${key}.` } };
  }
  const item = items.get(itemId);
  // One box for a two-gap question: "Could borrow" is "Could I borrow your charger?".
  const text = item && [answer, expandGapAttempt(item.prompt, answer) ?? ''].find((written) => needsOpenCheck(item, written));
  if (!item || !text) return { result: marked };

  const decision = await judgeOpenAnswer({ client, endpoint: '/api/review/practice-check', item, answer: text });
  if (decision.kind === 'response') return { response: decision.response };
  const { headers } = decision;
  if (decision.kind === 'right') {
    return { result: { correct: true, nearly: false, feedback: 'That is right.', correctSentence: answer }, headers };
  }
  if (decision.kind === 'wrong') {
    return { result: decision.reason ? { ...marked, feedback: decision.reason } : marked, headers };
  }
  const notice = decision.kind === 'unchecked'
    ? openAnswerNotice('unchecked', { answer, correctSentence: marked.correctSentence })
    : openAnswerNotice('other', {
      answer, done: again, message: otherAnswerMessage(item, text), correctSentence: marked.correctSentence, hint: item.hint ?? null,
    });
  return { result: { notice }, headers };
}
