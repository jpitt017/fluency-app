/** Help and examples for the grammar "Use it" sentences. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-01-04.json' with { type: 'json' };
import weeks05to08 from '../../../supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-05-08.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const grammarSentences = joinWeekFiles(['weeks'], [
  ['grammar-use-it-support-weeks-01-04.json', weeks01to04],
  ['grammar-use-it-support-weeks-05-08.json', weeks05to08],
]);
