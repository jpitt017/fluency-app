import 'server-only';
import { weekDetails as details } from './content/week-details.mjs';
import { listeningSupport } from './content/listening-support.mjs';
import { readingSupport } from './content/reading-support.mjs';
import { vocabularyExercises as vocabularyBank } from './content/vocabulary-exercises.mjs';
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
