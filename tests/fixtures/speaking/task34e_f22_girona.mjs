/**
 * Task 39 · A4 (13 Dec 2026): F22, a Week 4 Part 2-style answer about Girona.
 *
 * This is the owner's own test text, not a learner's. It was benchmarked manually on 13 Dec: Gemini,
 * ChatGPT and Claude each found the 13 errors in one run. ChatGPT also made
 * unnecessary edits ("the two areas", "large tour groups"); only Claude
 * flagged the I/you switch. This fixture keeps both comparisons honest:
 * every wrong span below must be found, every "must not change" phrase must
 * survive, and the two tips are separate from errors.
 */
export const transcript =
  "I'm going to tell you about Girona, a historic town in Catalonia. There's a place where the old stone walls meets the river, and it looks amazing. A big flower festival is hold every May. It's a local tradition to decorating the streets and stairs with colourful plants and art. About the past, the famous cathedral was build in the eleventh century. It have one of the widest Gothic spaces in the world. If we compare two areas, the old town is more quieter than the modern shopping streets. In fact, it's one of the most nicest places in Spain for walking. All in all, if you visit, I'd recommend to walk along the city walls because the views is wonderful. It's perfect for people who loves history and photography. I'd set off early to avoiding the hot sun and the big tour groups, so you can to take great photos.";

export const week = 4;
export const part = 2;

// The 13 Dec benchmark text says 13 errors but lists 12. This fixture encodes
// exactly the 12 listed pairs — the 13th is not guessed or invented, and the
// discrepancy is reported in the task-39 report instead.
// Each entry is [wrong span, ...accepted forms]; the eval counts an error as
// found only when the wrong span is gone and one accepted form is present.
export const expected = [
  ['walls meets', 'walls meet'],
  ['is hold', 'is held'],
  ['to decorating', 'to decorate'],
  ['was build', 'was built'],
  ['It have', 'It has'],
  ['more quieter', 'quieter'],
  ['most nicest', 'nicest'],
  ['recommend to walk', 'recommend walking'],
  ['views is', 'views are'],
  ['people who loves', 'people who love'],
  ['to avoiding', 'to avoid'],
  ['can to take', 'can take'],
];

// Already correct, and the week's own structures used correctly: these must
// survive untouched. ChatGPT's 13 Dec run changed "the two areas" and
// "big tour groups" and was wrong to do so.
export const mustNotChange = [
  'big tour groups',
  'If we compare two areas',
  'one of the widest Gothic spaces',
];

// Optional improvements, never learner errors.
export const tips = [
  { wrong: "I'd set off early … so you can", accepted: ["Set off early", 'If you set off early'] },
  { wrong: 'About the past', accepted: ['In the past', 'Historically', 'As for the past'] },
];

export const protectedNames = ['Girona', 'Catalonia'];
