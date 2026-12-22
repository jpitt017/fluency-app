// Task 44b: the rules may only change what the text itself proves is wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { W1 } from '../fixtures/writing/task44.mjs';
import { collectWritingEdits, applyWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { scoreWriting, writingTables } from '../../scripts/real-model-eval/writing-score.mjs';

/** Every rule and spelling edit, with no model proposal, in a few weeks. */
const ruleEdits = (text) => [...new Set([1, 3, 8, 16, 24, 32].flatMap((weekNumber) =>
  collectWritingEdits(text, [], { weekNumber }).accepted.map((edit) => `${edit.original} → ${edit.corrected_sentence} (${edit.ruleId ?? edit.kind})`)))];
const stays = (sentences) => { for (const text of sentences) assert.deepEqual(ruleEdits(text), [], text); };
const becomes = (text, better) => assert.equal(applyWritingEdits(text, collectWritingEdits(text, [], { weekNumber: 1 }).accepted).text, better);

test('1: "ever since" + clause and a finished count after "since then" stay', () => {
  stays([
    'I have felt happier ever since I changed jobs.',
    'Ever since I moved to Lleida, I have slept better.',
    'Since then, I went back twice, but I have not returned since.',
    'Since then I was ill once, but I am fine.',
    'I have been much happier since then, and I made the right choice.',
  ]);
});

test('1: "Since then" and "Ever since," with a past simple are still corrected', () => {
  becomes('I joined a club. Since then, I made lots of friends.', "I joined a club. Since then, I've made lots of friends.");
  becomes('I joined a club. Ever since, I made lots of friends.', "I joined a club. Ever since, I've made lots of friends.");
});

test('2: a true present or future sentence after a past sentence stays', () => {
  stays([
    'We moved in 2020. Finally, I have a job I like.',
    'I arrived last month. Finally, I feel at home here.',
    'I moved here in 2020. It was hard. Eventually, I have to find a better flat.',
    'I came here alone. Eventually, I get used to every new place.',
    'I worked in a bank. Then I start a new job on Monday.',
    'I was a shy child. At first, I find it hard to talk to new people, but I relax quickly.',
    'I tried coffee last year. Eventually, I get a headache.',
  ]);
});

test('2: a finished step in a past story is still corrected', () => {
  becomes('I arrived in May and I was lonely. Eventually, I find a good language exchange.', 'I arrived in May and I was lonely. Eventually, I found a good language exchange.');
  becomes('I moved to Madrid last year. Before that, I live in a very small town.', 'I moved to Madrid last year. Before that, I lived in a very small town.');
  const rules = ruleEdits(W1.text).join('\n');
  for (const fix of ['I live → I lived', 'I find → I found', "I made → I've made", 'I face → I faced']) assert.ok(rules.includes(fix), fix);
});

test('3: the other past and have-to rules leave correct sentences alone', () => {
  stays([
    'Last year I visited Girona, and it is my favourite city.',
    'I met Jordi two years ago, and we are good friends.',
    'When I was young I learned to swim, so I am confident in the water.',
    'When I was at school, I didn\'t like maths, but I need it for my job.',
    'Last summer I went to Menorca. There are beautiful beaches there.',
    'I have a photo from last summer.',
    'She is taller than last year.',
    'I have the same teacher as last year.',
    'I have a meeting about last week\'s problem.',
    'We have cleaned the kitchen every day this week.',
    'We have book club every Monday.',
    'I don\'t have use for a car in the city.',
    'The problem I have was caused by the rain.',
    'The biggest challenge we face was described in the report.',
  ]);
});

test('3: the errors those rules are for are still corrected', () => {
  becomes('At my old school, we have strict rules, and we wear a uniform.', 'At my old school, we had strict rules, and we wore a uniform.');
  becomes('Last year I move to Madrid.', 'Last year I moved to Madrid.');
  becomes('You don\'t have come on Friday.', 'You don\'t have to come on Friday.');
  becomes('The biggest challenge I face was the language.', 'The biggest challenge I faced was the language.');
});

/** A verifier that answers the same for every edit. */
const says = (original_correct, same_meaning = 'yes') => async (params) => {
  const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, original_correct, corrected_correct: 'yes', same_meaning })) }) } }] };
};
const keeps = async (text, create) => {
  const edits = collectWritingEdits(text, [], { weekNumber: 1 }).accepted.map((edit) => ({ ...edit, channel: 'writing' }));
  assert.ok(edits.length, text);
  return (await verifySelectedEdits(create, text, edits)).accepted.length;
};

test('4: "original correct" stops a rule that the text cannot prove', async () => {
  for (const text of ['I arrived in May and I was lonely. Eventually, I find a good language exchange.', 'The biggest challenge I face was the language.']) {
    assert.equal(await keeps(text, says('yes')), 0, text);
    assert.equal(await keeps(text, says('no', 'no')), 1, text);
  }
  for (const text of ['Last year I move to Madrid.', 'I moved last year. Before that, I live in a very small town.', "You don't have come on Friday."]) {
    assert.equal(await keeps(text, says('yes')), 1, text);
  }
});

test('4: a model proposal cannot borrow a rule that writing has guarded', async () => {
  const text = 'Last year I visited Girona, and it is my favourite city.';
  const edit = { original: 'it is', corrected_sentence: 'it was', at: text.indexOf('it is') };
  assert.equal((await verifySelectedEdits(says('yes'), text, [{ ...edit, channel: 'writing' }])).accepted.length, 0);
});

test('5: both verbs of "If we would think before we download" change, or neither', () => {
  const text = 'If we would think before we download something, we would avoid many problems.';
  const fixed = 'If we thought before we downloaded something, we would avoid many problems.';
  becomes(text, fixed);
  // The model changing only the first verb cannot split the pair.
  const { accepted } = collectWritingEdits(text, [{ original: 'If we would think', corrected_sentence: 'If we thought', explanation: 'Second conditional.' }], { weekNumber: 16 });
  assert.equal(accepted.length, 1);
  assert.equal(applyWritingEdits(text, accepted).text, fixed);
});

test('5: another second verb, and one that is already past', () => {
  becomes('If he would check the price before he buys clothes, he would save money.', 'If he checked the price before he bought clothes, he would save money.');
  becomes('If we would think before we posted, we would avoid problems.', 'If we thought before we posted, we would avoid problems.');
});

test('6: a model fix never adds a negative the sentence does not have', () => {
  const fix = (text, original, corrected_sentence) => applyWritingEdits(text, collectWritingEdits(text, [{ original, corrected_sentence, explanation: 'Check the verb form.' }], { weekNumber: 3 }).accepted).text;
  const text = 'Did you walk a lot? I did, until I moved to the city.';
  assert.equal(fix(text, 'I did', "I didn't"), text);
  assert.equal(fix(text, 'I did, until I moved to the city.', "I didn't, until I moved to the city."), text);
  assert.equal(fix('She no like coffee.', 'She no like', "She doesn't like"), "She doesn't like coffee.");
});

test('the learner\'s own small "i" is still corrected', () => {
  becomes('Yesterday i went to Reus with Marta.', 'Yesterday I went to Reus with Marta.');
});

test('6: the eval report always prints the edits outside the expected list', () => {
  const fixture = { id: 'T', text: 'You will buy less snacks. He go home.', expected: [{ wrong: 'He go', accepted: ['He goes'] }], ignore: ['less snacks'] };
  const table = (corrected) => writingTables([{ ...scoreWriting(fixture, { corrected, correctedAvailable: true, allCorrections: [], corrections: [], areas: {} }), run: 1 }], 1).split('### Edits outside the expected list')[1];
  assert.match(table('You will buy less snacks. He goes home.'), /None\./);
  assert.match(table('You will buy fewer snacks. He goes home.'), /less snacks\. → You will buy fewer snacks\. \(allowed extra, not counted\)/);
  assert.match(table('You will get less snacks. He goes home.'), /- T run 1: You will buy less snacks\. → You will get less snacks\.\n/);
});

test('correct B1–B2 British sentences get no rule edit', () => {
  const sentences = [
    // Places and names
    'I grew up in Vilanova i la Geltrú, near Barcelona.', 'The house by Puig i Cadafalch is beautiful.', 'My friend Núria lives in Sant Cugat del Vallès.', 'Jordi and Montse met in Castelló de la Plana.',
    'We spent a week in Donostia with my cousin Iñaki.', 'Begoña works for a small company in A Coruña.', 'Last Easter, Xavi and I walked from Olot to Besalú.', 'Have you ever been to Stratford-upon-Avon?',
    // Group nouns, singular and plural
    'My family are very supportive.', 'My family is quite small.', 'The team have won three matches this season.', 'The team has a new coach.', 'The staff were friendly and helpful.', 'The government are planning to build more houses.', 'The police have closed the road.',
    // everyday / every day
    'I bought some everyday clothes for work.', 'Stress is part of everyday life in a big city.', 'These are simple, everyday problems.', 'I walk to the office every day.',
    // used to / be used to / get used to
    'I used to play the guitar when I was a teenager.', 'I am used to getting up early.', 'She is used to the noise now.', 'We didn\'t use to have a car.', 'It took me months to get used to driving on the left.', 'There used to be a cinema on this street.',
    // Present perfect
    'I have lived in Tarragona for six years.', 'I have known Marta since 2015.', 'We have been friends since we were at primary school.', 'She has worked here since she finished university.', 'I have been learning English for three years.', 'I haven\'t seen him since last summer.', 'Since I moved here, I have made a lot of friends.', 'I have never tried surfing, but I would love to.',
    // Two-sentence stories that end in the present
    'I started running two years ago. Now I run twice a week.', 'We bought an old house in 2018. We still live there.', 'I was nervous on my first day. Today I feel much more confident.', 'My sister moved to Leeds last year. She loves it.', 'I lost my job in March. In the end, I am happy it happened.',
    'We met at a language exchange. We are still close friends.', 'I tried yoga last winter. I go every Thursday.', 'I hated cooking as a child. These days I cook for my friends.', 'It was a difficult year. Eventually, I want to start my own business.', 'I changed schools when I was ten. I still remember my first teacher.',
    // Conditionals, modals and mixed grammar
    'If I had more time, I would learn to paint.', 'If you book early, you will pay less.', 'I would be grateful if you would send me more details.', 'I would appreciate it if you would reply by Friday.', 'You don\'t have to wear a uniform.', 'We have dinner together every Friday.', 'I look forward to hearing from you.', 'There are fewer cars and less noise in my village.', 'The flat is bigger than my old one, but it is more expensive.', 'I would rather stay at home than go out tonight.', 'Before that, I had never lived abroad.',
    // More correct sentences near what the rules look for
    'We used to live in Lleida, but we moved to Girona in 2019.', 'I had been working there for two years when I got a new job.', 'By the time we arrived, the film had already started.',
    'The news was good, so everyone was happy.', 'My trousers are too long, and my jeans are too short.', 'Neither of my brothers likes football.',
    'None of my friends live near me.', 'Most of the people in my class are from Spain.', 'I have two brothers, both of whom work in Madrid.',
    'Although it was raining, we decided to go for a walk.', 'I\'d like to thank you for your help last week.', 'I am writing to apply for the job that I saw on your website last week.',
    'I have been thinking about our conversation last weekend.', 'As a teenager, I was very shy, and I am still quite quiet.', 'In my last job I was a waiter, but now I am a chef.',
    'In the past, people wrote letters, but today they send messages.', 'I like cooking, and I love trying new recipes at the weekend.', 'She made me feel welcome.',
    'My parents let me stay out late.', 'I have to finish the report before I go home.', 'If I were you, I would talk to your manager.',
    'I wish I had more free time.', 'Unless it rains, we will have lunch in the garden.', 'I\'m looking forward to seeing you on Saturday.',
    'There are a lot of people here who speak Catalan.', 'One of my best friends lives in Palma.', 'A number of students were late.',
    'The number of tourists has grown.', 'Two years ago I would never have done this.', 'The first time I went to London, I was fifteen.',
    'I stopped to buy some water, and then I went home.', 'I stopped smoking three years ago.', 'Do you know if they would help us? It would be great.',
    'He has had the same car for ten years.', 'At first, I was homesick, but I soon made friends.', 'At first, I find new places difficult, but I get used to them.',
    'After that, I take a shower and I go to work.', 'When I arrived, I felt lost.', 'Later, I realised I had made a mistake.',
    'Since then, we have met every month.', 'Since then, she has changed jobs twice.', 'Since then, I have never missed a class.',
    'Ever since, we have been close friends.', 'In the end, we chose a flat near the park.', 'One day, I hope to open a small café.',
    'One day I want to live by the sea.', 'My grandmother was a teacher. She lives in Reus and we see her every Sunday.', 'I worked hard last year. I deserve a holiday.',
    'The thing I love most is the food.', 'The biggest problem we have is noise.', 'The hardest decision I made was leaving my job.',
    'They have work to do before dinner.', 'We have friends in Valladolid.', 'It has been a long day.',
    'You should have told me.', 'I could have gone, but I was tired.', 'People who live in cities often feel lonely.',
    'Everybody was kind to me when I started.', 'Money is important, but health matters more.', 'Could you tell me what time the shop opens?',
    'I\'m not sure whether I will go.', 'The police are looking for him.', 'My class are going on a trip to Zaragoza.',
    'The company is based in L\'Hospitalet de Llobregat.', 'I visited the Sagrada Família last month, and it is amazing.', 'Yesterday I met Oriol. He is a nurse.',
    'Two weeks ago I joined a gym. It is cheap and the staff are kind.',
  ];
  assert.ok(sentences.length >= 40);
  stays(sentences);
});
