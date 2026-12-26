/** Word help and word checks for the reading texts. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/reading-support-weeks-01-04.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const readingSupport = joinWeekFiles(['weeks'], [
  ['reading-support-weeks-01-04.json', weeks01to04],
]);
