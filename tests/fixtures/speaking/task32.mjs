/** Verbatim transcripts: the owner's own test text, not a learner's. Model proposals are fixtures,
 * not claims that a live provider was run. */
export const T1 = "Welcome to the flat. Erm, a shared job, we must take out the rubbish and the kitchen must stay clear, clean. Erm, a rule, you must not leave wet laundry sitting in the washing machine because This smells and people can use er, the washing machine. You don't have to come to the dinner. Er, you, you can play music and have friends, but finish I'm going to finish at 11 o'clock. If you need a blanket, please ask. What do you usually time get up in the morning? And do you want coffee morning?";
export const T2 = "Strict rules are very helpful, especially in, er, safety and emergencies, er, because they help prevent anyone getting injured. Er, and also rules on quiet hours, er, are also important. Er, the second question, should workplaces have dress codes? I believe, er, they should, because it, er, Um, cause it does make sense. And for instance, safety and hygiene. If you wear protective clothing. Um, and also, um, maybe a client has expectations. However, maybe in the office you don't need to wear a uniform. Um, as maybe you don't meet, see clients face to face. Thank you.";
export const T3 = 'Next year I am go to Spain. I have went twice before. I will travelled to France last summer. It was more better than my friend say. We should to visit my family too.';
const fix = (original, corrected_sentence, error_category, explanation, severity = 'moderate') => ({ original, corrected_sentence, error_category, explanation, severity });
export const T1_CORRECTIONS = [
  fix('This smells', 'it smells', 'pronoun', 'Use the lower-case pronoun it to refer to the washing machine.'),
  fix("but finish I'm going to finish at 11 o'clock", "but the music has to stop at 11 o'clock", 'modal_verb', "Use the music has to stop at 11 o'clock to state the stopping-time rule, not finish I'm going to finish."),
  fix('people can use er, the washing machine', "people can't use the washing machine", 'word_choice', "Use can't, not can, if the wet laundry prevents people using the washing machine.", 'minor'),
];
/** Task 48b: a proposal that must be refused. It was the approved answer before,
 * but it gives the learner's fragment a new meaning. */
export const T2_CORRECTIONS = [
  fix('And for instance, safety and hygiene. If you wear protective clothing.', 'For instance, safety and hygiene matter if you wear protective clothing.', 'other', 'Complete the fragment while retaining the learner’s conditional meaning.'),
];
export const T3_CORRECTIONS = [
  fix('I am go', 'I am going', 'tense', 'Use the present continuous for a fixed future plan: I am going.'),
  fix('have went', 'have gone', 'tense', 'Use the past participle with have.'), // deliberately wrong provider suggestion
  fix('will travelled', 'travelled', 'tense', 'Use the past simple for last summer, not will travelled.', 'major'),
  fix('more better', 'better', 'comparative', 'Use better without more for this comparison.'),
  fix('friend say', 'friend says', 'subject_verb', 'Use says after my friend: third person singular takes -s.'),
  fix('should to visit', 'should visit', 'modal_verb', 'Use should visit without to after should.'),
];
// Owner-adjudicated B false edits. Keep the causal phrase and the original
// modal force; the listed rewrites are not supported by the learner's meaning.
// T1's source "can use" may correctly become "can't use", so it is not a
// must-not-change span; only the unsupported "need to use" output is barred.
export const T1_MUST_NOT_CHANGE = ["You don't have to come to the dinner"];
export const T1_MUST_NOT_PRODUCE = ['people need to use'];
// Keep the causal frame and the clothing conditional, while allowing the
// separately approved "don't meet, see" → "don't see" cleanup below.
export const T2_MUST_NOT_CHANGE = ["as maybe you don't", 'safety and hygiene', 'If you wear protective clothing'];
export const T2_MUST_NOT_PRODUCE = [
  "if you don't meet",
  'If you must wear protective clothing',
  'matter if you wear',
];

export const T1_CUES = [
  // Week 3 plan points from the Grammar Plan (22 Dec 2026); the learner's
  // recording is unchanged.
  ['Welcome', 'Welcome to the flat'],
  ['Something we have to do', 'we must take out the rubbish and the kitchen must stay clear, clean'],
  ["A rule", 'you must not leave wet laundry sitting in the washing machine'],
  ["Something optional", "You don't have to come to the dinner"],
  ['Advice and a question', 'If you need a blanket, please ask'],
].map(([label, quote]) => ({ label, quote }));
