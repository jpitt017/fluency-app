import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import vocabularyMeanings from './vocabulary-meanings.json';
import inputReasons from './input-reasons.json';
import vocabPractice from '../../supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json';
import retiredGrammar from './retired-grammar-items.json';
import { createReviewEnricher, visibleReviewSources } from './review-card-enrichment.mjs';
import { isLearnerVisibleWeek } from './week-content-status.mjs';
import type { ErrorReviewMeta, VocabReviewMeta } from '@/lib/b1b2/types';

const sources = {
  details,
  vocabularyBank,
  vocabularyMeanings,
  inputReasons,
  vocabPractice,
  retiredGrammar,
};
/** Cards use published weeks only: a card is matched by its text, not by a week. */
const enricher = createReviewEnricher(visibleReviewSources(sources, isLearnerVisibleWeek));
/** Practice items of every week: the practice-check route asks checkWeekOpen() first. */
const allWeeks = createReviewEnricher(sources);

export function enrichErrorReviewCard(card: {
  prompt_sentence?: string | null;
  corrected_sentence?: string | null;
  context_sentence?: string | null;
  normalized_key?: string | null;
  explanation?: string | null;
}): ErrorReviewMeta {
  return enricher.enrichErrorReviewCard(card) as ErrorReviewMeta;
}

export function enrichVocabReviewCard(card: {
  term?: string | null;
  definition?: string | null;
  example?: string | null;
  translation_es?: string | null;
}): VocabReviewMeta {
  return enricher.enrichVocabReviewCard(card) as VocabReviewMeta;
}

/** The course week of one practice item, or null when there is no such item. */
export function reviewPracticeItemWeek(itemId: string): number | null {
  return (allWeeks.getRecordById(itemId.trim()) as { week: number } | null)?.week ?? null;
}

export const { checkReviewCardAnswer } = enricher;
export const { checkReviewPracticeItem } = allWeeks;
