/** The speaking plan of every week. The browser has only published weeks: see ../speaking-routes.json. */
import weeks01to04 from '../../../supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json' with { type: 'json' };
import weeks05to08 from '../../../supabase-b1-b2/content/curriculum/speaking-routes-weeks-05-08.json' with { type: 'json' };
import { joinWeekFiles } from './join-weeks.mjs';

export const speakingRoutes = joinWeekFiles(['weeks'], [
  ['speaking-routes-weeks-01-04.json', weeks01to04],
  ['speaking-routes-weeks-05-08.json', weeks05to08],
]);
