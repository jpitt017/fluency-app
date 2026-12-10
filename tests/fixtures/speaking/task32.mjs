/** Verbatim learner recordings supplied by the owner; model proposals are fixtures,
 * not claims that a live provider was run. */
export const T1 = "Welcome to the flat. Erm, a shared job, we must take out the rubbish and the kitchen must stay clear, clean. Erm, a rule, you must not leave wet laundry sitting in the washing machine because This smells and people can use er, the washing machine. You don't have to come to the dinner. Er, you, you can play music and have friends, but finish I'm going to finish at 11 o'clock. If you need a blanket, please ask. What do you usually time get up in the morning? And do you want coffee morning?";
export const T2 = "Strict rules are very helpful, especially in, er, safety and emergencies, er, because they help prevent anyone getting injured. Er, and also rules on quiet hours, er, are also important. Er, the second question, should workplaces have dress codes? I believe, er, they should, because it, er, Um, cause it does make sense. And for instance, safety and hygiene. If you wear protective clothing. Um, and also, um, maybe a client has expectations. However, maybe in the office you don't need to wear a uniform. Um, as maybe you don't meet, see clients face to face. Thank you.";
export const T3 = 'Next year I am go to Spain. I have went twice before. I will travelled to France last summer. It was more better than my friend say. We should to visit my family too.';
const fix = (original, corrected_sentence, error_category, explanation, severity = 'moderate') => ({ original, corrected_sentence, error_category, explanation, severity });
export const T1_CORRECTIONS = [
  fix("but finish I'm going to finish at 11 o'clock", "but the music has to stop at 11 o'clock", 'modal_verb', "Use the music has to stop at 11 o'clock to state the stopping-time rule, not finish I'm going to finish."),
  fix('people can use er, the washing machine', "people can't use the washing machine", 'word_choice', "Use can't, not can, if the wet laundry prevents people using the washing machine.", 'major'),
];
export const T2_CORRECTIONS = [
  fix('And for instance, safety and hygiene. If you wear protective clothing.', 'For instance, for safety and hygiene, you need to wear protective clothing.', 'other', 'Complete the fragment with you need to wear to explain the safety requirement.'),
];
export const T3_CORRECTIONS = [
  fix('I am go', 'I am going', 'tense', 'Use the present continuous for a fixed future plan: I am going.'),
  fix('have went', 'have gone', 'tense', 'Use the past participle with have.'), // deliberately wrong provider suggestion
  fix('will travelled', 'travelled', 'tense', 'Use the past simple for last summer, not will travelled.', 'major'),
  fix('more better', 'better', 'comparative', 'Use better without more for this comparison.'),
  fix('friend say', 'friend says', 'subject_verb', 'Use says after my friend: third person singular takes -s.'),
  fix('should to visit', 'should visit', 'modal_verb', 'Use should visit without to after should.'),
];
export const T1_CUES = [
  ['One requirement (have to)', 'we must take out the rubbish and the kitchen must stay clear, clean'],
  ["One thing not allowed (mustn’t)", 'you must not leave wet laundry sitting in the washing machine'],
  ["One optional thing (don’t have to)", "You don't have to come to the dinner"],
  ['Advice for your flatmate', 'If you need a blanket, please ask'],
  ['A question about routines', 'What do you usually time get up in the morning'],
].map(([label, quote]) => ({ label, quote }));
