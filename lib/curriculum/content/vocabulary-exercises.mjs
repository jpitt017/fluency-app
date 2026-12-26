/** The vocabulary exercises of every week, with their answers. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const vocabularyExercises = joinWeekFiles(['weeks'], [
  ['vocabulary-exercises-weeks-01-04-v2.json', weeks01to04],
]);
