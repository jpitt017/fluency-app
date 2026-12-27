/** The extra practice for Review word cards, with its answers. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json' with { type: 'json' };
import weeks05to08 from '../../../supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-05-08.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const vocabularyReview = joinWeekFiles(['items'], [
  ['vocab-review-practice-weeks-01-04.json', weeks01to04],
  ['vocab-review-practice-weeks-05-08.json', weeks05to08],
]);
