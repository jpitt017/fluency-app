import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import {
  deriveWeekParticipleBases,
  participleCheckItems,
  type ParticipleItem,
} from './participle-practice.mjs';

/**
 * The grammar "Participle check" for one week, built on the server from
 * that week's own grammar practice: the verbs the week already teaches
 * come first, then the rest of the shared list. A week with no authored
 * grammar practice has no check (null), exactly like the grammar task
 * itself — so this appears on every week that has grammar practice today
 * (Weeks 1–4) and on any future week the same way, with no week list to
 * maintain here.
 *
 * Only learner-safe items leave the server: prompts, base cues and choose
 * options. The answers stay in the shared list and behind the mark route.
 */
export function participleCheckForWeek(weekNumber: number): ParticipleItem[] | null {
  const items = details.weeks.find((week) => week.number === weekNumber)?.grammar.practice.items;
  if (!items?.length) return null;
  return participleCheckItems(weekNumber, deriveWeekParticipleBases(items));
}
