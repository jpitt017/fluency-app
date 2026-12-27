/** Word help and word checks for the listening tracks. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/listening-support-weeks-01-04.json' with { type: 'json' };
import weeks05to08 from '../../../supabase-b1-b2/content/curriculum/listening-support-weeks-05-08.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const listeningSupport = joinWeekFiles(['weeks'], [
  ['listening-support-weeks-01-04.json', weeks01to04],
  ['listening-support-weeks-05-08.json', weeks05to08],
]);
