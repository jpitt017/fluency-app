import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import listeningSupport from '../../supabase-b1-b2/content/curriculum/listening-support-weeks-01-04.json';
import readingSupport from '../../supabase-b1-b2/content/curriculum/reading-support-weeks-01-04.json';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import vocabularyMeanings from './vocabulary-meanings.json';
import { extraWordKey } from './extra-words.mjs';
import { authoredPhrases, type CourseText } from './saved-words.mjs';
import { practisedTerms } from './vocabulary-review-link.mjs';

/** One course text and the phrases the course explains in it (server only). */
export function courseText(week: number, skill: 'reading' | 'listening'): CourseText | null {
  const text = skill === 'reading'
    ? details.reading.weeks.find((entry) => entry.week === week)?.text
    : details.listening.weeks.find((entry) => entry.week === week)?.script;
  const support = (skill === 'reading' ? readingSupport : listeningSupport).weeks.find((entry) => entry.week === week);
  if (!text || !support) return null;
  const definitions = vocabularyMeanings.weeks.find((entry) => entry.week === week)?.definitions ?? [];
  const practice = new Set(practisedTerms(vocabularyBank.weeks.find((entry) => entry.week === week)).map(extraWordKey));
  return { text, practice, phrases: authoredPhrases(support, Object.fromEntries(definitions.map((entry) => [entry.target.toLowerCase(), entry.definition]))) };
}
