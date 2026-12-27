// The owner's own test text, not a learner's.
// Reconstructed from the five verbatim fragments supplied in Task 33.
// The rest of the original 97-word draft was not supplied.
export const text = `Hi Alex,

Welcom to the flat We is very happy that you are coming to live with us. Everyone have a diferent routine here. We have to take the bins out every Thursday and you must not leave bags in the hall.

You don't have to cook for us, but you can join us for dinner when you want. We all get on with each other very good. We can arange togther, if you like, and you should try the little shop near the park on Green Street for your first breakfast here.

See you in Saturday!`;

const correction = (original, corrected_sentence, error_category, explanation) => ({
  original, corrected_sentence, error_category, explanation, severity: 'moderate',
});
export const candidate = {
  feedback: 'Good job covering all the points! Just tidy up the language.',
  areas: Object.fromEntries(Object.entries({ content: 5, communicative_achievement: 5, organisation: 4, language: 2 })
    .map(([key, score]) => [key, { score, strength: '“Welcom to the flat We is very happy”', improvement: '' }])),
  corrections: [
    correction('very good', 'very well', 'word_choice', 'Use the adverb well to describe how you get on.'),
    correction('We is very happy', 'We are very happy', 'subject_verb', 'Use are with the subject we, not is.'),
    correction('Everyone have', 'Everyone has', 'subject_verb', 'Use has with the singular subject everyone.'),
    correction('in Saturday', 'on Saturday', 'preposition', 'Use on before a day of the week.'),
    correction('Welcom', 'Welcome', 'spelling', 'Spell welcome with an e at the end.'),
    correction('diferent', 'different', 'spelling', 'Spell different with two fs.'),
    correction('arange togther,', 'arrange together,', 'spelling', 'Spell arange as arrange and togther as together.'),
  ],
};
