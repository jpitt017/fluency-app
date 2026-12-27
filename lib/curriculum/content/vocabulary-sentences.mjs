/** Help and examples for the vocabulary sentences. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/vocab-sentence-support-weeks-01-04.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const vocabularySentences = joinWeekFiles(['items'], [
  ['vocab-sentence-support-weeks-01-04.json', weeks01to04],
]);
