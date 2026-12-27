/** The model answers, focus questions and key phrases for speaking. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/speaking-support-weeks-01-04.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const speakingSupport = joinWeekFiles(['weeks'], [
  ['speaking-support-weeks-01-04.json', weeks01to04],
]);
