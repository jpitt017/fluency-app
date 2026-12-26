/** The main course file of every week: grammar, words, texts, scripts, tasks and models. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json' with { type: 'json' };
import weeks05to08 from '../../../supabase-b1-b2/content/curriculum/weeks-05-08-details.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const weekDetails = joinWeekFiles([
  'weeks',
  'reading.weeks', 'reading.textTypes', 'reading.extensive.stock',
  'listening.weeks', 'listening.extensive.stock',
  'writing.weeks',
], [
  ['weeks-01-04-details.json', weeks01to04],
  ['weeks-05-08-details.json', weeks05to08],
]);
