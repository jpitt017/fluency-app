// "Use it" feedback: the two fixed rules behind it, in every week, in speaking
// and in writing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WEEKS, checkRule } from '../fixtures/missed-fixes.mjs';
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
  ],
  stay: [
    'I used to get up at six.', 'We used to live near the sea.', 'It is used to cut paper.', 'This knife is used to open boxes.',
    'I have some scissors and they are used to cut paper.', 'It is now used to store old bikes.', 'The room is not used to teach children.',
    'It gets used to clean the floor.', 'I am used to change.', 'She is used to help from her neighbours.', 'I am used to work.',
    "I'm used to the noise.", 'We are used to cold winters.', 'I did not use to like tea.', 'The app I use is used to learn English.',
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
