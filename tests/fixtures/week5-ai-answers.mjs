// What the AI suggested in the three-run Week 5 test (GitHub run 51974239636),
// for invented sentences. The second check said each time: the learner's words
// are wrong, the correction is right, the meaning is the same.

/** [skill, text, suggestions, text at the end]. The same text = nothing changes. */
export const NOTE_ANSWERS = [
  ['writing', 'My tips for a good password. Must be a strong word.', [['Must be a strong', 'It must be a strong']]],
  ['writing', 'My tips for a good password. Must be a strong word.', [['Must be a strong word.', 'It must be a strong word.']]],
  ['writing', 'My phone is broken. Must be a cheap one.', [['Must be a cheap', 'It must be a cheap']]],
  ['writing', 'My phone is broken. Must be a cheap one.', [['Must be a cheap one.', 'It must be a cheap one.']]],
  ['writing', 'I am looking for a flat. Must be near the station.', [['Must be near', 'That must be near']]],
  ['writing', 'A strange job advert. Must be a good singer.', [['Must be a good', 'It must be a good']]],
  ['writing', 'Two things for the party. Must be fake.', [['Two things for the party. Must be fake.', 'Two things for the party must be fake.']]],
  ['writing', 'I want to buy a phone. Must be a cheap one.', [['Must be a cheap one', 'It must be a cheap one']]],
  ['writing', 'I want a strange story. Must be a joke.', [['Must be a joke', 'It must be a joke']]],
  ['speaking', 'What do you need? Must be a real password.', [['What do you need? Must be a real password.', 'What do you need? It must be a real password.']]],
  ['speaking', 'I need a new bag. Must be a blue one. Must be a cheap one.', [['I need a new bag. Must be a blue one. Must be a cheap one.', 'I need a new bag. It must be a blue one. It must be a cheap one.']]],
  ['speaking', 'I want a strange story. Must be a joke.', [['I want a strange story. Must be a joke.', 'I want a strange story. It must be a joke.']]],
  ['speaking', 'I am looking for a flat. Must be near the station.', [['I am looking for a flat. Must be near the station.', 'I am looking for a flat; it must be near the station.']]],
  // The note stays, and the other suggestion gets the right small letter.
  ['writing', 'A strange job advert. Must be a good singer.', [['A strange', 'It is A strange']], 'It is a strange job advert. Must be a good singer.'],
  ['writing', 'Two things for the party. Must be fake.', [['Two things', 'There are Two things'], ['Must be fake.', 'It must be fake.']], 'There are two things for the party. Must be fake.'],
].map(([skill, text, suggestions, result = text]) => ({ skill, text, suggestions, result }));
