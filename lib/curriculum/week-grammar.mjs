/**
 * This week's grammar, as the correction step needs it (task 34c · A1).
 *
 * One week is not only its syllabus grammar label: the page also shows
 * "Grammar to try" lines, the route's own language frames and the key phrases
 * for the week. A correction pass that is told only "Passive voice" misses the
 * learner's wrong passive, and one told nothing at all misses the week's whole
 * target. Everything here is derived from the authored content, so it applies
 * to every week (1–32) that has a syllabus entry, and adds the route and
 * phrase content for the weeks that have authored speaking support (1–4).
 *
 * Browser code imports week-grammar-structures.mjs instead: the speaking support
 * read here holds the focus answers and the model answer.
 *
 * Pure .mjs, no I/O, so the unit tests and the server share one source.
 */
import syllabus from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json' with { type: 'json' };
import routesJson from '../../supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json' with { type: 'json' };
import supportJson from '../../supabase-b1-b2/content/curriculum/speaking-support-weeks-01-04.json' with { type: 'json' };
import { weekGrammarStructures } from './week-grammar-structures.mjs';
import { profilePromptLines, structureProfiles } from './week-grammar-profiles.mjs';

export { weekGrammarStructures };

const weeksByNumber = new Map((syllabus.weeks ?? []).map((week) => [week.number, week]));
const routesByWeek = new Map((routesJson.weeks ?? []).map((row) => [row.week, row]));
const supportByWeek = new Map((supportJson.weeks ?? []).map((row) => [row.week, row]));

/** The route's language frames, split into the phrases a learner can say. */
export function routePhrases(weekNumber) {
  const route = routesByWeek.get(Number(weekNumber));
  if (!route) return [];
  return [...new Set(
    (route.route ?? [])
      .flatMap((step) => String(step.language ?? '').split(/·|\//))
      .map((phrase) => phrase.trim().replace(/[.。]$/, ''))
      .filter((phrase) => phrase.length > 2),
  )];
}

/** The week's authored key phrases (the "Key phrases" line). */
export function keyPhrases(weekNumber) {
  const support = supportByWeek.get(Number(weekNumber));
  return Array.isArray(support?.noticePhrases) ? [...support.noticePhrases] : [];
}

/**
 * Everything the correction step should know about the week's grammar.
 *
 * @param {number|null|undefined} weekNumber
 * @returns {{ week: number|null, grammarPoints: string[], structures: string[], profiles: object[], routePhrases: string[], keyPhrases: string[], instruction: string, text: string }|null}
 */
export function weekGrammarBrief(weekNumber) {
  const week = Number(weekNumber);
  if (!Number.isInteger(week) || week < 1 || week > 32) return null;
  const row = weeksByNumber.get(week);
  if (!row && !routesByWeek.get(week) && !supportByWeek.get(week)) return null;
  const grammarPoints = [row?.mainGrammar, row?.secondaryGrammar].filter(Boolean).map((value) => String(value).trim());
  const structures = weekGrammarStructures(week);
  const frames = routePhrases(week);
  const phrases = keyPhrases(week);
  const grammarLabel = grammarPoints.join('; ');
  const instruction = grammarLabel
    ? `This week's grammar is ${grammarLabel}. Check every instance of these structures in the answer and correct any that are wrong. Do not change a structure that is already correct.`
    : '';
  // B1: the week's own structure profiles — description, correct examples and
  // the typical learner errors with their corrections — travel with the brief
  // into both correction passes.
  const profiles = structureProfiles(structures);
  const profileLines = profilePromptLines(structures);
  const parts = [];
  if (instruction) parts.push(`THIS WEEK'S TARGET GRAMMAR:\n- ${instruction}`);
  if (structures.length) parts.push(`- Structures to check one by one: ${structures.join('; ')}.`);
  if (profileLines.length) parts.push(`TARGET STRUCTURE PROFILES:\n${profileLines.join('\n')}`);
  if (frames.length) parts.push(`- The week's route frames (the learner is trying to use these): ${frames.join(' · ')}.`);
  if (phrases.length) parts.push(`- The week's key phrases: ${phrases.join(' · ')}.`);
  return {
    week,
    grammarPoints,
    structures,
    profiles,
    routePhrases: frames,
    keyPhrases: phrases,
    instruction,
    text: parts.join('\n'),
  };
}

/** The phrase list the counters use: the authored key phrases, or the route's
 *  own frames when the week has no "Key phrases" line (task 34c · C1). */
export function weekPhraseList(weekNumber) {
  const phrases = keyPhrases(weekNumber);
  if (phrases.length) return phrases;
  return routePhrases(weekNumber);
}
