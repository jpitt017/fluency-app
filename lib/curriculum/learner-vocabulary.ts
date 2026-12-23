import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyMeanings from './vocabulary-meanings.json';
import { VOCABULARY_STRESS } from './vocabulary-stress.mjs';

const recorded: Record<string, string> = {
  'turning point': '/audio/module-1/turning-point.mp3',
  'get used to': '/audio/module-1/get-used-to.mp3',
  'look back on': '/audio/module-1/look-back-on.mp3',
  'get on with': '/audio/module-1/get-on-with.mp3',
  'settle down': '/audio/module-1/settle-down.mp3',
};
const typeNames: Record<string, string> = { 'v.': 'verb', 'n.': 'noun', 'n. phr.': 'noun phrase', 'v. phr.': 'verb phrase', 'mw. v.': 'multi-word verb', 'phr. v.': 'phrasal verb', 'adv.': 'adverb', 'adj.': 'adjective' };
/**
 * `audioUrl` is set only where a recording exists: a card without one has no
 * Listen button and never uses a computer voice (Task 49 · 7.63). `ipa` is set
 * for the cards added on 19 Dec 2026.
 */
export type LearnerVocabularyCard = { word: string; type: string; meaning: string; example: string; use: 'P' | 'B'; audioUrl: string | null; ipa: string | null; /** "CHALlenge" */ stress: string | null };

/** Explicit learner-safe vocabulary projection. Missing authoring meanings fail closed. */
export function learnerVocabulary(weekNumber: number): LearnerVocabularyCard[] | null {
  const week = details.weeks.find(entry => entry.number === weekNumber);
  if (!week) return null;
  const definitions = vocabularyMeanings.weeks.find(entry => entry.week === weekNumber)?.definitions;
  const entries: { target: string; example: string; type?: string; use?: string; ipa?: string }[] = [
    ...week.vocabulary.core, ...week.vocabulary.collocations, ...week.vocabulary.optional,
  ];
  return entries.map(entry => {
    const meaning = definitions?.find(definition => definition.target === entry.target)?.definition;
    if (!meaning) throw new Error(`Missing vocabulary meaning for ${entry.target}`);
    return { word: entry.target, type: typeNames[entry.type ?? ''] ?? 'phrase', meaning, example: entry.example,
      use: entry.use === 'P' ? 'P' : 'B', audioUrl: recorded[entry.target] ?? null, ipa: entry.ipa ?? null, stress: VOCABULARY_STRESS[entry.target] ?? null };
  });
}

/**
 * "15 words and phrases + 1 word family" (task 49 · 7.26). The first number is
 * the cards in the Words step; `newCards` in the week plan also counts a word
 * family that has no card of its own there.
 */
export function vocabularyCountText(weekNumber: number): string | null {
  const vocabulary = details.weeks.find(entry => entry.number === weekNumber)?.vocabulary;
  if (!vocabulary) return null;
  const cards = vocabulary.core.length + vocabulary.collocations.length + vocabulary.optional.length;
  const families = Math.max(0, vocabulary.newCards - cards);
  const words = `${cards} words and phrases`;
  return families ? `${words} + ${families} word ${families === 1 ? 'family' : 'families'}` : words;
}
