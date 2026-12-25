/**
 * Task 34 / F5 (W4 Writing Draft 1, "A place you really liked").
 * The owner's own test text, not a learner's. Failing case: feedback invented a boundary correction inside a fixed
 * task-frame ("To begin with, we" -> "To begin with. We") and missed most real
 * errors. The draft also ends on a bare frame ("All in all") with no final
 * sentence.
 */
export const text = `Last month I spend three days in Seville, and it was become my favourite city. It is a popular destiny for people who likes history and sun.

To begin with, we visited the big cathedral, who was builded in the 15th century. A busy market holds every Sunday, where you can buy fresh regional food and nice memories.

Later, we walked to Triana, a street where you can listen music at night. It is more quiet than the centre and one of the most pretty areas in Spain. One nice habit is sharing small plates, and flamenco is an old tradition there.

All in all`;

export const prompt = "A place you really liked. Describe a place you visited and really liked. Where is it, what can you see or do there, and why would you recommend it?";

export const targetGrammar = 'passive (was built / is held); comparatives and superlatives';

export const targetKeywords = ['local', 'custom', 'destination', 'tradition'];

// Expected learner errors that a good correction pass should catch (>= 9/11).
export const expectedCorrections = [
  { original: 'spend', corrected: 'spent' },
  { original: 'was become', corrected: 'became' },
  { original: 'destiny', corrected: 'destination' },
  { original: 'who likes', corrected: 'who like' },
  { original: 'To begin with, we visited the big cathedral, who was builded', corrected: 'which was built' }, // semantic anchor
  { original: 'builded', corrected: 'built' },
  { original: 'A busy market holds', corrected: 'is held' },
  { original: 'nice memories', corrected: 'souvenirs' },
  { original: 'listen music', corrected: 'listen to music' },
  { original: 'more quiet', corrected: 'quieter' },
  { original: 'most pretty', corrected: 'prettiest' },
];

// A model-proposed correction that MUST be rejected (false positive).
export const forbiddenCorrections = [
  { original: 'with, we', corrected_sentence: 'with. We', error_category: 'punctuation', explanation: 'Use a full stop between two complete sentences, then start the next sentence with a capital letter.' },
  { original: 'To begin with, we', corrected_sentence: 'To begin with. We', error_category: 'punctuation', explanation: 'Use a full stop between two complete sentences, then start the next sentence with a capital letter.' },
  { original: 'All in all', corrected_sentence: 'All in all.', error_category: 'punctuation', explanation: 'Finish the sentence with a full stop.' },
];
