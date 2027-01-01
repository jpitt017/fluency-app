// "Use it" feedback: the two fixed rules behind it, in every week, in speaking
// and in writing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WEEKS, better, checkRule, writtenBetter } from '../fixtures/missed-fixes.mjs';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';

checkRule('used-to-ing', {
  pairs: [
    ['I am used to get up at six.', 'I am used to getting up at six.'],
    ["I'm not used to speak in meetings.", "I'm not used to speaking in meetings."],
    ['She is used to live near the sea.', 'She is used to living near the sea.'],
    ['We are used to work at night.', 'We are used to working at night.'],
    ['I got used to drive on the left.', 'I got used to driving on the left.'],
    ['It is hard to get used to eat so late.', 'It is hard to get used to eating so late.'],
    ['My parents are used to have lunch at three.', 'My parents are used to having lunch at three.'],
    ['Are you used to wake up so early?', 'Are you used to waking up so early?'],
    ['I am used to wake up early.', 'I am used to waking up early.'],
    ['We are used to wake up early.', 'We are used to waking up early.'],
    ['He is used to wake up early.', 'He is used to waking up early.'],
    // The other verbs of the same subject.
    ['I am used to get up early and go to the gym.', 'I am used to getting up early and going to the gym.'],
    ['I am used to get up, eat and run.', 'I am used to getting up, eating and running.'],
    ['We got used to eat at home and watch films.', 'We got used to eating at home and watching films.'],
    ['She is used to live alone and likes it.', 'She is used to living alone and likes it.'],
    ['I am used to live alone and like it.', 'I am used to living alone and like it.'],
    // The text says that "they" are people.
    ['My parents have a farm. They are used to get up early and feed the cows.', 'My parents have a farm. They are used to getting up early and feeding the cows.'],
    ['My friends moved to Norway. They got used to live in the cold.', 'My friends moved to Norway. They got used to living in the cold.'],
  ],
  stay: [
    'I used to get up at six.', 'We used to live near the sea.', 'It is used to cut paper.', 'This knife is used to open boxes.',
    'I have some scissors and they are used to cut paper.', 'It is now used to store old bikes.', 'The room is not used to teach children.',
    'It gets used to clean the floor.', 'I am used to change.', 'She is used to help from her neighbours.', 'I am used to work.',
    "I'm used to the noise.", 'We are used to cold winters.', 'I did not use to like tea.', 'The app I use is used to learn English.',
    'They are used to wake people up.', 'They are used to wake up early.', 'These are used to wake people up.', 'It is used to wake people up.',
    'My alarm clocks are used to wake people up.', 'I have two alarms. They are used to wake people up.', 'They can get used to cut wood.', 'Old knives can get used to cut wood.',
    'I bought alarms for my parents. They are used to wake them up.', 'My kids have alarms. They are used to wake up the family.',
    'I like these apps. My friends use them. They are used to learn words.', 'The nurses have a robot and a screen. They are used to check patients.',
    'The money I got used to pay my rent.', 'The car she got used to belong to my uncle.',
  ],
});

checkRule('before-change-past', {
  pairs: [
    ['Before I start my new job, I always go to bed late. Now I go to bed at ten.', 'Before I started my new job, I always went to bed late. Now I go to bed at ten.'],
    ['Before I move to Madrid, I usually drive to work. Now I take the metro.', 'Before I moved to Madrid, I usually drove to work. Now I take the metro.'],
    ['Before I start this course, I never speak English, but now I speak it every day.', 'Before I started this course, I never spoke English, but now I speak it every day.'],
    ['I always eat fast food before I start my new job. Now I cook at home.', 'I always ate fast food before I started my new job. Now I cook at home.'],
    ['Before I start my new job, I always wake up late and miss the bus. Now I walk.', 'Before I started my new job, I always woke up late and missed the bus. Now I walk.'],
    ['Before I start my new job, I always wake up late and watch TV. Now I go for a run.', 'Before I started my new job, I always woke up late and watched TV. Now I go for a run.'],
    ['Before I start my new job, I always get up, eat and run. Now I walk.', 'Before I started my new job, I always got up, ate and ran. Now I walk.'],
    ['Before I start my new job, I always eat bread and cheese and drink coffee and water. Now I cook.', 'Before I started my new job, I always ate bread and cheese and drank coffee and water. Now I cook.'],
    ['Before I start my new job and move house, I always sleep late. Now I get up at six.', 'Before I started my new job and moved house, I always slept late. Now I get up at six.'],
    ['Before I have children, I often go out at night. Now I stay at home.', 'Before I had children, I often went out at night. Now I stay at home.'],
    ['Before I moved here, I live with my parents.', 'Before I moved here, I lived with my parents.'],
    ["Before she met my husband, she doesn't like football.", "Before she met my husband, she didn't like football."].map((text) => text.replaceAll('my husband', 'her husband')),
  ],
  stay: [
    'Before I start work, I always have a coffee.', 'Before I start work, I always have a coffee. Now I have tea too.',
    'Before I start my new job, I want to rest.', 'Before I start my new job, I need new shoes. Now I am looking for some.',
    'Before I start my new job, I always wake up late.', 'Before I start a new book, I always read the last page. Now I am reading a long one.',
    'Before I start my new job each day, I always buy a coffee. Now I make it at home.', 'Before I start my new job in the morning, I always read the news. Now I read it on the bus.',
    'Before I move to Leeds, I will sell my car. Now I have two cars.', 'Before I moved here, I think I was less happy.',
    'Before I go out, I always check the door.', 'Before we eat, we always wash our hands. Now we use soap.',
  ],
});

test('used to: a past habit is possible, so the change is only likely', () => {
  for (const text of ['I was used to play tennis when I was a child.', 'I am used to live in Bilbao, but now I live in York.', 'When I was young, I am used to get up late.']) {
    for (const week of WEEKS) for (const channel of ['speaking', 'writing']) {
      const found = learnerErrorRepairs(text, { weekNumber: week, channel }).filter((item) => item.rule_id === 'used-to-ing');
      assert.ok(found.every((item) => item.contextual), text);
    }
  }
});

/** Every rule that changes a verb changes the verbs joined to it. */
const JOINED = {
  both: [
    ['I usually am getting up, eating and running.', 'I usually get up, eat and run.'],
    ['It helps me to waking up, eating and working.', 'It helps me to wake up, eat and work.'],
    ['It helped me saving time, improving my English and understanding people.', 'It helped me save time, improve my English and understand people.'],
    ['The problem started when I have gone out and seen him.', 'The problem started when I went out and saw him.'],
    ['The problem started when I have changed jobs, moved and begun a course.', 'The problem started when I changed jobs, moved and began a course.'],
    ['Since then, I am becoming stronger and running more.', "Since then, I've become stronger and run more."],
    ['I like read and write stories.', 'I like reading and writing stories.'],
    ['I love get up early, eat fruit and go to the beach.', 'I love getting up early, eating fruit and going to the beach.'],
    ['I recommend to visit York and eat there.', 'I recommend visiting York and eating there.'],
    ['I can to swim and to run.', 'I can swim and run.'],
    ['I must going home and cooking dinner.', 'I must go home and cook dinner.'],
    ['Yesterday I wake up late and miss the bus.', 'Yesterday I woke up late and missed the bus.'],
    ['Yesterday I wake up, eat and run.', 'Yesterday I woke up, ate and ran.'],
    ['Last night I have pizza, play cards and go to bed.', 'Last night I had pizza, played cards and went to bed.'],
    ['Yesterday she wakes up late and watches TV.', 'Yesterday she woke up late and watched TV.'],
    ['I have never went there and saw the sea.', 'I have never gone there and seen the sea.'],
    ['I want that he comes and helps me.', 'I want him to come and help me.'],
    ['Where she works and lives?', 'Where does she work and live?'],
    ['My parents lives in Spain and works in a shop.', 'My parents live in Spain and work in a shop.'],
    ['If you works late and goes home tired, rest.', 'If you work late and go home tired, rest.'],
    ['The people who lives and works here are kind.', 'The people who live and work here are kind.'],
  ],
  writing: [
    ["I'm looking forward to see my family and eat paella.", "I'm looking forward to seeing my family and eating paella."],
    ['I avoid eat at night and drink coffee.', 'I avoid eating at night and drinking coffee.'],
    ['I want to going home and sleeping.', 'I want to go home and sleep.'],
    ['I am start a course and meet people.', 'I am starting a course and meeting people.'],
    ['Last year I have visited Rome and seen the Pope.', 'Last year I visited Rome and saw the Pope.'],
    ['Since then, I went to classes and began a course.', "Since then, I've gone to classes and begun a course."],
    ['When I will arrive and will see you, I will call.', 'When I arrive and see you, I will call.'],
  ],
};
test('a repaired verb takes its joined verbs with it', () => {
  for (const week of WEEKS) {
    for (const [said, fixed] of JOINED.both) assert.equal(better(said, week), fixed, `week ${week}`);
    for (const [said, fixed] of [...JOINED.both, ...JOINED.writing]) assert.equal(writtenBetter(said, week), fixed, `week ${week}, writing`);
  }
});

test('a noun, or a verb with its own subject or time, is not joined', () => {
  for (const [said, fixed] of [
    ['I am used to eat breakfast and lunch at home.', 'I am used to eating breakfast and lunch at home.'],
    ['I am used to get a lot of help and support.', 'I am used to getting a lot of help and support.'],
    ['I am used to get up early, but go to bed late.', 'I am used to getting up early, but go to bed late.'],
    ['I like read books and live music.', 'I like reading books and live music.'],
    ['I like go to the beach and have a dog.', 'I like going to the beach and have a dog.'],
    ['Yesterday I get food and water.', 'Yesterday I got food and water.'],
    ['Last week I go for a walk and run.', 'Last week I went for a walk and run.'],
    ['Last summer I go to Italy and want to return.', 'Last summer I went to Italy and want to return.'],
    ['They loves food and drinks.', 'They love food and drinks.'],
    ['I usually am relaxing at home, watching TV.', 'I usually relax at home, watching TV.'],
    ['I usually am working at home, and cooking is my hobby.', 'I usually work at home, and cooking is my hobby.'],
  ]) {
    assert.equal(better(said, 6), fixed);
    assert.equal(writtenBetter(said, 6), fixed);
  }
});
