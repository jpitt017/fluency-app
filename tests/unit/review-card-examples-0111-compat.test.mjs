// 0111 changes five Review card examples. Both rolling-deployment directions,
// without a database: either text is only shown, never compared or parsed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const migration = read('supabase-b1-b2/migrations/0111_review_card_examples.sql');
const undo = read('docs/rollouts/review-card-examples-0111-undo.sql');
const code = (sql) => sql.replace(/^\s*--.*$/gm, '');

/** The (term, from, to) rows of a file. */
function rows(sql) {
  const text = "'((?:[^']|'')*)'";
  const list = sql.match(/from \(values([\s\S]*?)\) as t\(/)[1];
  return [...list.matchAll(new RegExp(`\\(${text},\\s*${text},\\s*${text}\\)`, 'g'))]
    .map((match) => match.slice(1).map((value) => value.replaceAll("''", "'")));
}

test('0111 names the five cards, and each new example is the old one without its note', () => {
  assert.deepEqual(rows(migration).map(([term]) => term).sort(), [
    'break your journey', 'catch up (with)', 'invite (someone) round', 'pop round', 'put (something) off',
  ]);
  for (const [term, before, after] of rows(migration)) {
    assert.ok(before.startsWith(`${after} `), term);
    assert.match(after, /[.?]$/, term);
  }
});

test('the new examples are the ones in the course file', () => {
  const cards = new Map(JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json')).weeks
    .flatMap((week) => [...week.vocabulary.core, ...week.vocabulary.collocations, ...week.vocabulary.optional])
    .map((entry) => [entry.target, entry.example]));
  for (const [term, , after] of rows(migration)) {
    if (term === 'invite (someone) round') assert.ok(!cards.has(term), 'the retired card is not in the course');
    else assert.equal(after, cards.get(term), term);
  }
});

test('0111 and its undo write one column of one table and nothing else', () => {
  for (const sql of [migration, undo]) {
    const body = code(sql).toLowerCase();
    assert.deepEqual(body.match(/\bupdate public\.\w+ set \w+/g), ['update public.vocab_items set example']);
    assert.doesNotMatch(body, /\b(?:insert|delete|truncate|drop|alter|create|grant|revoke|commit|rollback|execute)\b/);
    assert.deepEqual([...new Set(body.match(/public\.\w+/g))].sort(), ['public.vocab_decks', 'public.vocab_items']);
  }
});

test('the undo is the exact reverse', () => {
  assert.deepEqual(rows(undo), rows(migration).map(([term, before, after]) => [term, after, before]));
});

test('old app and new app: the example is only shown, so either text works', () => {
  // The weekly practice finds a card by deck and term, never by its example.
  assert.doesNotMatch(read('lib/b1b2/week-vocab-review.ts'), /example/);
  const data = read('lib/b1b2/data.ts');
  assert.match(data, /example/, 'Review reads the example from the card row');
  assert.doesNotMatch(data, /\.eq\(\s*['"][\w.]*example|example\s*===/);
});
