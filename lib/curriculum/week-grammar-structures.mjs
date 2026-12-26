/**
 * The grammar structures of each week, from its syllabus labels alone, so that
 * browser code can use them without loading the week's answers, model texts or
 * outline. The list is built by scripts/build-browser-content.mjs. `ownProfile`
 * has the labels with their own entry in week-grammar-profiles.mjs: that file has
 * example sentences, so only the server loads it.
 */
import labelsByWeek from './week-grammar-labels.json' with { type: 'json' };

/** The named structures a correction pass can actually look for. Ordered so the
 *  week's main grammar is checked before its light grammar. */
const STRUCTURE_RULES = [
  [/passive/i, 'the passive (be + past participle: "It was built in 1500", "It is held in August")'],
  [/comparativ/i, 'comparatives (adjective + -er, or more + adjective, + than: "quieter than Madrid")'],
  [/superlativ/i, 'superlatives (the + adjective + -est, or the most + adjective: "the cheapest city")'],
  [/used to|would/i, 'past habits with used to / would + base verb (not "would eating")'],
  [/present perfect continuous/i, 'the present perfect continuous (have/has been + -ing + for/since)'],
  [/present perfect/i, 'the present perfect with for, since, already and yet ("I\'ve lived here for two years")'],
  [/past perfect/i, 'the past perfect for an earlier past ("I had never lived alone before")'],
  [/relative clause/i, 'relative clauses (who, which, that, where, whose + verb agreement: "people who like art")'],
  [/comparatives? and superlatives?/i, 'comparatives and superlatives'],
  [/future/i, 'future forms (will / going to / present continuous; present simple after when and if)'],
  [/conditional/i, 'first and second conditionals (if + present, will; if + past, would)'],
  [/modal/i, 'modal verbs (must, have to, don\'t have to, should, can/could + base verb)'],
  [/question form|question/i, 'question forms (auxiliary before subject)'],
  [/narrative tense/i, 'narrative tenses (past simple, past continuous, past perfect)'],
  [/present simple/i, 'the present simple (third person -s)'],
  [/gerund|infinitive|verb pattern/i, 'verb patterns after like, want, enjoy, look forward to, used to'],
  [/article/i, 'articles (a / an / the, and no article for general plurals)'],
  [/countable|uncountable|quantifier/i, 'countable and uncountable nouns (much/many, a few/a little)'],
  [/reported speech/i, 'reported speech (statement word order; both tenses are correct when the fact is still true)'],
  [/phrasal verb/i, 'phrasal verbs and their word order'],
];

export function splitLabels(value) {
  return String(value ?? '')
    .split(/[;·]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The named structures for a week, from its main and light grammar labels.
 * A label with no recognised structure still comes back verbatim so a pass can
 * be told about it instead of silently checking nothing.
 */
export function weekGrammarStructures(weekNumber) {
  const week = labelsByWeek[Number(weekNumber)];
  if (!week) return [];
  const labels = [...splitLabels(week.mainGrammar), ...splitLabels(week.secondaryGrammar)];
  const structures = [];
  for (const label of labels) {
    // A label with its own authored profile is already one structure; the word
    // patterns below would misread it ("supposed to", "third conditional").
    if (week.ownProfile.includes(label) && !STRUCTURE_RULES.some(([, text]) => text === label)) {
      structures.push(label);
      continue;
    }
    const matched = STRUCTURE_RULES.filter(([pattern]) => pattern.test(label)).map(([, text]) => text);
    if (matched.length) structures.push(...matched);
    else if (label) structures.push(label);
  }
  return [...new Set(structures)];
}
