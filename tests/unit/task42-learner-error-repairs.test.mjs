import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerErrorRepairs, learnerErrorRuleFor, pastFrameRanges, LEARNER_ERROR_RULES } from '../../lib/curriculum/learner-error-repairs.mjs';
import { checkedSpeakingCorrections, obviousSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { falseCorrectionReason, strandedPrepositions } from '../../lib/b1b2/false-correction-guard.mjs';
import { writingGrammarRuleFor } from '../../lib/curriculum/writing-grammar-rules.mjs';
import { weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { planLinesForWeek } from '../../lib/curriculum/phrase-error-finders.mjs';
import { STRUCTURE_PROFILES } from '../../lib/curriculum/week-grammar-profiles.mjs';

const weekOptions = (week) => ({ weekNumber: week, structures: weekGrammarStructures(week), planLines: planLinesForWeek(week) });
const pairs = (text, week = 3) => learnerErrorRepairs(text, weekOptions(week)).map((item) => [item.original, item.corrected_sentence]);
const better = (text, week = 3) => applyAllCorrections(text, checkedSpeakingCorrections(text, [], { weekNumber: week })).text;

/** One error clause beside a correct clause: only the error changes. */
function twoClause(week, text, expectedBetter) {
  assert.equal(better(text, week), expectedBetter, `week ${week}: ${text}`);
}

// ---------------------------------------------------------------- item 7 ---
test('item 7: present continuous for a habit becomes the present simple, not "am always doing"', () => {
  assert.deepEqual(pairs('At home, I always am doing the dishes after dinner.'), [['I always am doing', 'I always do']]);
  for (const week of [1, 8, 16, 32]) {
    twoClause(week, 'I usually am waking up late, but today I am working from home.', 'I usually wake up late, but today I am working from home.');
    twoClause(week, 'My brother is cooking now, and she often is helping him.', 'My brother is cooking now, and she often helps him.');
  }
  // "I'm always doing" (complaining) and a real present continuous stay.
  assert.deepEqual(pairs("I'm always losing my keys. We are watching a film right now."), []);
});

// ---------------------------------------------------------------- item 8 ---
test('item 8: want/wanted that + clause becomes want + object + to', () => {
  for (const week of [2, 9, 21]) {
    twoClause(week, 'The teachers made this rule because they wanted that we listen to the lesson.', 'The teachers made this rule because they wanted us to listen to the lesson.');
    twoClause(week, 'I want that she comes with us, and I know that she likes the beach.', 'I want her to come with us, and I know that she likes the beach.');
  }
  // "I know that we listen" and "want that one" are not touched.
  assert.deepEqual(pairs('I know that we listen carefully. I want that one, please.'), []);
});

// ---------------------------------------------------------------- item 9 ---
test('item 9: like/love/enjoy + bare verb becomes -ing; nouns and "would like" stay', () => {
  for (const week of [1, 5, 18]) {
    twoClause(week, 'On Sundays I like relax and preparing my clothes for the week.', 'On Sundays I like relaxing and preparing my clothes for the week.');
    twoClause(week, 'I enjoy read books, and my sister likes films.', 'I enjoy reading books, and my sister likes films.');
  }
  assert.deepEqual(pairs('I would like visit Paris. I love travel. I like my work. They love dance.'), []);
});

// --------------------------------------------------------------- item 10 ---
test('item 10: past context — old school, childhood, yesterday — clause-scoped', () => {
  const text = 'Yes, we have many rules at my old school in my town. For example, we mustn\'t use our phones inside the classroom.';
  assert.deepEqual(pairs(text), [['we have', 'we had'], ["we mustn't use", "we weren't allowed to use"]]);
  for (const week of [4, 12, 27]) {
    twoClause(week, 'At my old school, we cannot talk during lunch, and I think that rule was too much.', "At my old school, we couldn't talk during lunch, and I think that rule was too much.");
    twoClause(week, 'When I was a child, I live in a village. Now I live in Madrid.', 'When I was a child, I lived in a village. Now I live in Madrid.');
  }
  // A routine clause and an opinion beside the past one are never touched.
  assert.equal(better('Every day I eat breakfast, but yesterday, I eat nothing.'), 'Every day I eat breakfast, but yesterday, I ate nothing.');
  assert.deepEqual(pastFrameRanges('I think strict rules are good. My school has a canteen.'), []);
  // A past yes/no question makes the "Yes, …" answer past.
  assert.deepEqual(learnerErrorRepairs('Yes, we have a uniform.', { question: 'Did your school have strict rules?' }).map((i) => i.corrected_sentence), ['we had']);
  assert.deepEqual(learnerErrorRepairs('Yes, we have a uniform.', { question: 'Does your school have strict rules?' }), []);
});

// --------------------------------------------------------------- item 11 ---
test('item 11: on weekends / on the weekend → at the weekend; "in the weekend" keeps its 41c rule', () => {
  for (const week of [3, 7, 30]) {
    twoClause(week, 'Finally, what time do you usually wake up on weekends? I wake up at eight on Mondays.', 'Finally, what time do you usually wake up at the weekend? I wake up at eight on Mondays.');
  }
  assert.deepEqual(obviousSpeakingCorrections('I relax in the weekend.').map((i) => i.corrected_sentence), ['at the weekend']);
  assert.deepEqual(pairs('I like weekend trips. On weekend days I rest.'), []);
});

// --------------------------------------------------------------- item 12 ---
// Task 48b removed the rule: "I know have" is unclear, and "I know work is
// important" is correct English that the rule changed.
test('item 12 (removed in Task 48b): "know" is never changed to "now"', () => {
  for (let week = 1; week <= 32; week += 1) {
    for (const text of ['I moved here in 2020 and I know have many friends.', 'I know her well. I know how to cook.', 'I know work is important.', 'We know live music is popular here.']) {
      assert.deepEqual(pairs(text, week), [], `week ${week}: ${text}`);
    }
  }
});

// ---------------------------------------------------------------- item 4 ---
test('item 4: failed have to / mustn\'t / should attempts are repaired in every week that teaches them', () => {
  const week3 = 'First, we have clean the bathroom every Saturday. You mustn\'t to make loud noise. You don\'t have come to the kitchen. My advice is you should buying a warm blanket.';
  assert.equal(better(week3, 3), 'First, we have to clean the bathroom every Saturday. You mustn\'t make loud noise. You don\'t have to come to the kitchen. My advice is you should buy a warm blanket.');
  // The F28 present perfect is a failed "have to" in Week 3 (routine marker).
  assert.equal(better('First, we have cleaned the bathroom every Saturday.', 3), 'First, we have to clean the bathroom every Saturday.');
  // Outside a week that teaches have to, a present perfect is left alone.
  assert.equal(better('We have cleaned the bathroom every Saturday since 2020.', 3), 'We have cleaned the bathroom every Saturday since 2020.');
  for (const week of [6, 14, 29]) {
    twoClause(week, 'You can to book the tickets, and you can pay later.', 'You can book the tickets, and you can pay later.');
    twoClause(week, "I don't have pay for it, but I have to bring a coat.", "I don't have to pay for it, but I have to bring a coat.");
  }
  // "I have come", "we have finished" stay.
  assert.deepEqual(pairs('I have come to learn. We have finished the project. I have time.'), []);
});

test('item 4: question forms, passive, comparatives, relative clauses and agreement', () => {
  for (const week of [3, 10, 20]) {
    twoClause(week, 'What time you usually wake up? I wake up at seven.', 'What time do you usually wake up? I wake up at seven.');
    twoClause(week, 'Every year it is hold in September, and it was built in 1900.', 'Every year it is held in September, and it was built in 1900.');
    twoClause(week, 'The Graffier area is more quieter than the Gothic Quarter, and it is bigger.', 'The Graffier area is quieter than the Gothic Quarter, and it is bigger.');
    twoClause(week, "It's perfect for people who likes art, and it's cheap.", "It's perfect for people who like art, and it's cheap.");
    twoClause(week, 'I think strict rules is helpful, and the rule is clear.', 'I think strict rules are helpful, and the rule is clear.');
  }
  // What time do you…? and "What you need is rest." are not touched.
  assert.deepEqual(pairs('What time do you usually wake up? What you need is rest.'), []);
  // A measure is singular: "two hours is enough"; "one of the rules is" too.
  assert.deepEqual(pairs('Two hours is enough. One of the rules is strict. The news is good.'), []);
});

// ---------------------------------------------------------------- item 6 ---
test('item 6: plan-phrase near-misses use the plan form (generated from each week\'s plan lines)', () => {
  // Week 3 plan line "You don't have to…, but…".
  assert.deepEqual(pairs("You don't have to come to the kitchen every evening or you can cook in your room.", 3).find(([before]) => /or you can/.test(before)), ['or you can', 'but you can']);
  // The frame belongs to Week 3's plan, so another week does not generate it.
  assert.equal(pairs("You don't have to come to the kitchen or you can cook in your room.", 8).some(([before]) => /or you can/.test(before)), false);
  // "If you need…, just ask" (stative), "If I had…, I'd…" and "So, shall we
  // go with X and Y as our top two" in any week.
  for (const week of [2, 15, 26]) {
    twoClause(week, "And if you're needing extra shelves, just ask politely.", 'And if you need extra shelves, just ask politely.');
    twoClause(week, "If I have more time, I'd travel more, and I will call you.", "If I had more time, I'd travel more, and I will call you.");
  }
  assert.deepEqual(pairs('Shall we go with cleaning rota or quiet hours as our top two?', 3), [['rota or quiet', 'rota and quiet']]);
  // A first conditional ("If I have time, I'll…") is correct and stays.
  assert.deepEqual(pairs("If I have time, I'll help you."), []);
});

// ------------------------------------------------------------ F27 / F28 ---
const F27 = "At home, I always am doing the dishes in the kitchen after dinner. Every day, I wash the plates and put it in the cupboard. I do this job because my mother cooked very good food for us, so I want to help she. Yes, we have many rules at my old school in my town. For example, we mustn't use our phones inside the classroom. The teachers made this rule because they wanted that we listen to the lesson and pass the exams.";
const F28 = "Welcome to the flat. There are a few things you need to know. First, we have cleaned the bathroom every Saturday. For the rule, you mustn't make loud noise after 10 o'clock in night because our neighbours work early. Something optional is cooking dinner together. You don't have come to the kitchen every evening or you can cook in your room until 8. My advice is you should buy a warm blanket. And if you're needing extra shelves, just ask politely. Finally, what time you usually wake up on weekends?";

test('F27 and F28: the rules cover the expected spans and never touch the protected text', () => {
  const b27 = better(F27, 3);
  for (const phrase of ['I always do', 'help her', 'we had many rules', "we weren't allowed to use", 'wanted us to listen', 'after dinner', 'I do this job because']) assert.ok(b27.includes(phrase), phrase);
  const b28 = better(F28, 3);
  for (const phrase of ['we have to clean', 'at night', "don't have to come", 'but you can', 'if you need', 'what time do you usually wake up', 'at the weekend', 'Welcome to the flat', 'There are a few things you need to know', 'just ask politely']) assert.ok(b28.includes(phrase), phrase);
});

// ------------------------------------------------------- correct English ---
test('a correct B2 answer gets no rule-backed edit (F31 only loses "a" in "a half an hour")', () => {
  const F31 = "About a ten minute walk from my flat, there's a quiet little square tucked behind the main avenue that I go to almost every week. What makes it special is a row of old orange trees and a tiny corner bakery that sells fresh coffee and pastries. I really love spending time there because it feels like a peaceful pocket away from the traffic and the noise of the city. It's the ideal spot to sit on a bench, read for a half an hour and unwind after a long day. When I go on holiday, I generally prefer coastal towns with a bit of history rather than massive crowded resorts. I'm especially drawn to places where you can wander through narrow old streets in the morning and then head down to a quiet cove or beach in the afternoon. I enjoy that balance because it lets me soak up the local culture and architecture without feeling like I'm constantly rushing from one tourist attraction to the next.";
  assert.deepEqual(pairs(F31, 4), [['for a half an hour', 'for half an hour']]);
  for (const week of [1, 2, 3, 4, 8, 16, 24, 32]) {
    for (const sentence of [
      'Right now, I live in a small flat near the city centre.',
      "I've lived in Barcelona for three years, and I love it.",
      'If you work in an office, comfortable clothes make you feel better.',
      "But if you're working in an office with just your computer, you can relax.",
      'People should tell us before friends come.',
      "When I was a child, I didn't like vegetables, but now I love them.",
      'The museum, which was built in 1900, is free on Sundays.',
      'It is the most beautiful city I have ever visited.',
      'Students who study every day usually pass.',
      'My parents have lived here since 1990.',
      'I had to wear a uniform at my old school.',
      'There are lots of tourists in summer.',
      'You have to clean the bathroom, but you don\'t have to cook.',
      'We were not allowed to use our phones at my old school.',
    ]) assert.deepEqual(pairs(sentence, week), [], `week ${week}: ${sentence}`);
  }
});

// --------------------------------------------------------------- item 26 ---
test('item 26: a preposition that ends a relative clause is never removed (10 sentences)', () => {
  const sentences = [
    ["There's a quiet little square that I go to almost every week.", 'that I go to almost', 'that I go almost'],
    ['This is the flat I live in.', 'flat I live in.', 'flat I live.'],
    ['These are the people I work with.', 'people I work with', 'people I work'],
    ['It is the town that I grew up in, and I love it.', 'grew up in', 'grew up'],
    ['The music that we listened to was great.', 'listened to was', 'listened was'],
    ['That is the person I was talking about.', 'talking about', 'talking'],
    ['It is something I am really interested in.', 'interested in', 'interested'],
    ['This is the company I applied for last year.', 'applied for last', 'applied last'],
    ['She is the friend that I went on holiday with when I was young.', 'holiday with when', 'holiday when'],
    ['Barcelona is the city I come from.', 'come from', 'come'],
  ];
  for (const [sentence, before, after] of sentences) {
    assert.ok(strandedPrepositions(sentence).length >= 1, sentence);
    assert.equal(falseCorrectionReason(before, after, sentence), 'stranded_preposition', sentence);
    // No rule ever proposes the removal, and the sentence stays as it is.
    assert.equal(better(sentence, 4), sentence, sentence);
  }
  // The 41c "go to shopping" repair is untouched: "to" there is not stranded.
  assert.equal(falseCorrectionReason('go to shopping', 'go shopping', 'On Saturdays I go to shopping with my friends.'), null);
  assert.equal(better('On Saturdays I go to shopping with my friends.', 1), 'On Saturdays I go shopping with my friends.');
});

// --------------------------------------------------------- authorisation ---
test('authorisation: only the exact rule pair is rule-backed; never a new capital or "!"', () => {
  const text = 'I love live here.';
  assert.ok(learnerErrorRuleFor('love live', 'love living', text));
  assert.equal(learnerErrorRuleFor('love live', 'love Living', text), null);
  assert.equal(learnerErrorRuleFor('I love live here.', 'I love living here!', text), null);
  assert.equal(learnerErrorRuleFor('love live', 'love to live', text), null);
  assert.equal(writingGrammarRuleFor('rules is', 'rules are', '', 'I think strict rules is helpful.').id, 'learner-error:plural-subject-verb');
});

test('every structure profile still exists for all 58 structures and every week builds its options', () => {
  assert.equal(Object.keys(STRUCTURE_PROFILES).length, 58);
  for (let week = 1; week <= 32; week += 1) {
    assert.ok(Array.isArray(learnerErrorRepairs('We should to go.', weekOptions(week))));
  }
  assert.ok(LEARNER_ERROR_RULES.length >= 15);
});


test('eval 50163805653: "go with" (decide) and an -ing complement are protected (weeks 2, 3, 11)', () => {
  assert.equal(falseCorrectionReason('So shall we go with the historic town', 'So shall we go to the historic town'), 'meaning_changed');
  assert.equal(falseCorrectionReason("Let's go with a comedy", "Let's go to a comedy"), 'meaning_changed');
  assert.equal(falseCorrectionReason('Something optional is cooking dinner together', 'Something optional is to cook dinner together'), 'meaning_changed');
  assert.equal(falseCorrectionReason('My favourite thing was reading', 'My favourite thing was to read'), 'meaning_changed');
  // Real errors near these phrases are still fixed.
  assert.equal(falseCorrectionReason('She is go', 'She is going'), null);
  assert.equal(falseCorrectionReason('we go with bus', 'we go by bus'), null);
});

test('eval 50170237864: a narrowed edit is judged in its phrase; a superlative keeps its singular noun', () => {
  const transcript = 'Something optional is cooking dinner together. So shall we go with the museum? I think the cleaning rota are the most important thing.';
  assert.equal(falseCorrectionReason('cooking', 'to cook', transcript), 'meaning_changed');
  assert.equal(falseCorrectionReason('with', 'to', transcript), 'meaning_changed');
  assert.equal(falseCorrectionReason('I think the cleaning rota are the most important thing.', 'I think the cleaning rota are the most important things.', transcript), 'meaning_changed');
  assert.equal(falseCorrectionReason('the best idea', 'the best ideas', ''), 'meaning_changed');
  // Real errors stay fixable.
  assert.equal(falseCorrectionReason('are the most important thing', 'is the most important thing', transcript), null);
  assert.equal(falseCorrectionReason('two thing', 'two things', ''), null);
  assert.equal(falseCorrectionReason('I like cook', 'I like cooking', 'I like cook.'), null);
});

test('eval 50170237864: "tradition is make towers" is "is to make", never a passive with an object', () => {
  const fixes = s => learnerErrorRepairs(s, { weekNumber: 4 }).map(r => [r.original, r.corrected_sentence]);
  assert.deepEqual(fixes('One local tradition is make human towers on the square.'), [['is make', 'is to make']]);
  assert.deepEqual(learnerErrorRepairs('My goal is run half marathon in spring.', { weekNumber: 2 }).map(r => [r.original, r.corrected_sentence]), [['is run', 'is to run']]);
  assert.deepEqual(fixes('Every year a big festival is hold on September.'), [['is hold', 'is held']]);
  assert.deepEqual(fixes('The festival was hold.'), [['was hold', 'was held']]);
  assert.deepEqual(fixes('My plan is to visit Rome.'), []);
  assert.deepEqual(fixes('The idea is good.'), []);
  for (let week = 1; week <= 32; week += 1) {
    assert.ok(!learnerErrorRepairs('One local tradition is make human towers.', { weekNumber: week }).some(r => /made/.test(r.corrected_sentence)), `week ${week}`);
  }
});

test('eval 50170237864: "There are" keeps the present after a historical fact; the learner\'s own past still carries', () => {
  const pairs = (s, week) => learnerErrorRepairs(s, { weekNumber: week }).map(r => [r.original, r.corrected_sentence]);
  for (let week = 1; week <= 32; week += 1) {
    assert.ok(!pairs('The town was built many years ago and a summer festival is hold every August. There are many restaurants near the sea.', week)
      .some(([before]) => before === 'There are'), `week ${week}`);
  }
  assert.ok(pairs('At my old school, we have many rules. There are cameras in every class.', 10).some(([b, a]) => b === 'There are' && a === 'There were'));
  assert.ok(pairs('When I was a child, I live in Madrid. There is a big park near my house.', 10).some(([b, a]) => b === 'There is' && a === 'There was'));
});

test('eval 50177287018: have/has/had + bare verb gets the participle; nouns, adjectives and failed "have to" are left alone', () => {
  const pairs = s => learnerErrorRepairs(s, { weekNumber: 6 }).map(r => [r.original, r.corrected_sentence]);
  assert.deepEqual(pairs('I never had live abroad before, so the first months were hard.'), [['never had live', 'had never lived']]);
  assert.deepEqual(pairs("I've make some good friends now."), [["I've make", "I've made"]]);
  assert.deepEqual(pairs('She has went home.'), [['has went', 'has gone']]);
  assert.deepEqual(pairs('They have never visit Paris.'), [['have never visit', 'have never visited']]);
  for (const correct of ['I have work tomorrow.', 'We had live music.', 'I have help from my friends.', 'I have to make dinner.', 'I have lived here for two years.', 'I had my hair cut.', 'We have meet at six.', 'I have think about it.']) {
    for (let week = 1; week <= 32; week += 1) {
      assert.ok(!learnerErrorRepairs(correct, { weekNumber: week }).some(r => r.rule_id === 'perfect-participle'), `${correct} (week ${week})`);
    }
  }
});

test('eval 50177287018: a wide model edit that fixes a rule span differently does not take the rule repair down with it', () => {
  const transcript = 'One local tradition is make human towers on the square. And many people come to watch.';
  const out = checkedSpeakingCorrections(transcript, [
    { original: 'One local tradition is make human towers on the square.', corrected_sentence: 'One local tradition is made human towers in the square.', explanation: 'Use the passive and say in the square.', error_category: 'grammar', severity: 'moderate' },
  ], { weekNumber: 4 }).map(c => [c.original, c.corrected_sentence]);
  assert.ok(out.some(([b, a]) => b === 'is make' && a === 'is to make'), JSON.stringify(out));
  assert.ok(!out.some(([, a]) => /\bis made\b/.test(a)), JSON.stringify(out));
});

test('eval 50182805085: "go for" (choose) and "one" before a noun are correct English', () => {
  assert.equal(falseCorrectionReason('We decided to go for the historic town because it is great.', 'We decided to go to the historic town because it is great.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('First, one local tradition is La Marseillaise Festival.', 'First, a local tradition is the La Marseillaise Festival.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('one of the most nice', 'one of the nicest'), null);
  assert.equal(falseCorrectionReason('I go for walk', 'I go for a walk'), null);
  assert.equal(falseCorrectionReason('one person are', 'one person is'), null);
});
