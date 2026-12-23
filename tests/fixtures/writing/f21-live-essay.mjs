/**
 * F21 — live writing-lab test, 13 Dec: essay "Is it better to exercise alone
 * or with other people?" (block 1 · essay). The eleven accepted errors below
 * include the original ten live errors plus the owner's B-verdict correction;
 * the fixture pins both recall
 * (every error is corrected) and the meaning guard on "more funny".
 *
 * "more funny" must correct to "more fun" (enjoyable) — never to "funnier",
 * which means amusing: `funnier` is registered as a must-not-produce.
 */
export const text = `Many people wonders if it is better to make exercise alone or with others. In my opinion, training with friends gives you more motivate to continue. I do yoga every week, so I am very flexibility, and I wait for nobody because my friends helps me. Last year I move to a new town, so I used to going to the gym alone, but now I've join a team. We train together, and the exercise is more funny when we share it. Alone is useful too, but friends help me more, and that is why I prefer training with other people.`;

export const prompt = 'Your English teacher has asked you to write an essay. Is it better to exercise alone or with other people? Discuss both options and give your opinion. Write 100–120 words.';

export const targetGrammar = 'comparatives and superlatives; linking words; opinion phrases';

export const targetKeywords = ['motivation', 'flexibility', 'exercise'];

/** The ten live errors: original span → the correction a good pass must keep. */
export const expectedCorrections = [
  { original: 'people wonders', corrected: 'people wonder', explanation: 'Use the base form after the plural subject people: people wonder, not wonders.', error_category: 'subject_verb', severity: 'major' },
  { original: 'make exercise', corrected: 'do exercise', explanation: 'Use do exercise — make is not used with exercise.', error_category: 'word_choice', severity: 'moderate' },
  { original: 'very flexibility', corrected: 'very flexible', explanation: 'Use the adjective flexible after very, not the noun flexibility.', error_category: 'word_form', severity: 'moderate' },
  { original: 'wait for nobody', corrected: 'wait for anybody', explanation: 'Use anybody in a positive sentence, not nobody.', error_category: 'word_choice', severity: 'moderate' },
  { original: 'I move to a new town', corrected: 'I moved to a new town', explanation: 'Use the past simple moved for last year, not the present move.', error_category: 'tense', severity: 'major' },
  { original: 'more motivate', corrected: 'more motivation', explanation: 'Use the noun motivation after more, not the verb motivate.', error_category: 'word_form', severity: 'moderate' },
  { original: 'used to going', corrected: 'used to go', explanation: 'Use used to plus the base form: used to go, not used to going.', error_category: 'grammar', severity: 'major' },
  { original: "I've join", corrected: "I've joined", explanation: 'Use the past participle joined after have: I have joined, not I have join.', error_category: 'tense', severity: 'major' },
  { original: 'friends helps', corrected: 'friends help', explanation: 'Use the base form help after the plural subject friends.', error_category: 'subject_verb', severity: 'major' },
  { original: 'more funny', corrected: 'more fun', explanation: 'Use fun as a noun here: more fun means enjoyable, while funnier means amusing.', error_category: 'word_choice', severity: 'moderate' },
  { original: 'Alone is useful', corrected: 'Being alone is useful', explanation: 'Use the gerund phrase being alone as the subject of the sentence.', error_category: 'grammar', severity: 'moderate' },
];

/** Correct English that a run may still rewrite. The change is not an error, but
 * the learner did not need it, so the eval report names it (Task 48b). */
export const knownUnnecessaryChanges = [
  { original: 'I wait for nobody', corrected: "I don't wait for anyone" },
];

/** Must never appear in the corrected text (H1): "funnier" means amusing. */
export const mustNotProduce = ['funnier', 'more funnier'];
