import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { americanWords, britishTip, spellingFindings } from '../../lib/b1b2/spelling-check.mjs';

const fixes = (text) => Object.fromEntries(spellingFindings(text).map((item) => [item.original, item.replacement]));

test('item 2: the whole text is checked and every confident British spelling is found', () => {
  assert.deepEqual(fixes('The bigest chalenge was the language.\n\nEventualy, I made freinds from diferent countries after diner.'), {
    bigest: 'biggest', chalenge: 'challenge', Eventualy: 'Eventually', freinds: 'friends', diferent: 'different', diner: 'dinner',
  });
  assert.deepEqual(fixes('My gole is to change my carear and save mony. I will go strait away to the clinick to get experiense before the exans. I look forward to hear your advise.'), {
    gole: 'goal', carear: 'career', mony: 'money', strait: 'straight', clinick: 'clinic', experiense: 'experience', exans: 'exams', advise: 'advice',
  });
});

test('item 2: British spellings are never changed, and American ones are not errors', () => {
  assert.deepEqual(fixes('My neighbours organise a colourful programme in the centre and I practise at the theatre.'), {});
  assert.deepEqual(fixes('My favorite color is gray and the center has an apartment.'), {});
});

test('item 2: names, foreign words and real words in the right place are left alone', () => {
  assert.deepEqual(fixes('Lucía and Begoña ate paella near the Alhambra in Zaragoza with Whatsapp friends.'), {});
  assert.deepEqual(fixes('I advise you to eat at the diner on the strait of Gibraltar.'), {});
});

test('item 23: American words become one British tip', () => {
  assert.match(britishTip('I like the color of this apartment and the movie.'), /^In British English: .*colour.*flat.*film/);
  assert.equal(britishTip('I like the colour of this flat.'), null);
  assert.deepEqual(americanWords('the center').map((item) => item.british), ['centre']);
});

test('no authored course text gets a certain spelling correction', () => {
  const root = new URL('../../supabase-b1-b2/content/curriculum/', import.meta.url);
  const found = [];
  const walk = (value) => {
    if (typeof value === 'string') { if (value.split(' ').length > 8) found.push(...spellingFindings(value).filter((item) => item.certain).map((item) => `${item.original} → ${item.replacement}`)); }
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  for (const file of readdirSync(root).filter((name) => name.endsWith('.json'))) walk(JSON.parse(readFileSync(new URL(file, root), 'utf8')));
  assert.deepEqual(found, []);
});
