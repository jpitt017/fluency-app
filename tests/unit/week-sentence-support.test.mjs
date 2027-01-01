import { weekAccess } from '../helpers/week-access.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import * as contractions from '../../lib/b1b2/contractions.mjs';
import ts from 'typescript';
import { copiesExample, grammarSentenceCount, hasUnfilledStarter, sameSentenceWords } from '../../lib/curriculum/week-sentence-copy.mjs';
import { projectVocabularyExercises } from '../../lib/curriculum/vocabulary-exercise-projection.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const grammar = JSON.parse(read('supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-01-04.json'));
const vocabulary = JSON.parse(read('supabase-b1-b2/content/curriculum/vocab-sentence-support-weeks-01-04.json'));
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const bank = JSON.parse(read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'));
const revisedWeek3Model = "In our flat, you have to wash your dishes. You mustn't leave the front door open. You don't have to cook for everyone. Who do you usually go shopping with?";
const revisedV4Example = "In my town, it's a tradition to have a big festival in August, and visitors are invited to join.";

function renderPersonalSentenceBox(props) {
  const compiled = ts.transpileModule(read('components/b1b2/PersonalSentenceBox.tsx'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === 'react') return React;
      if (name === 'react/jsx-runtime') return ReactJsxRuntime;
      if (name === '@/lib/curriculum/week-tasks.mjs') return { ACTION_BUTTON_CLASS: 'action-button' };
      if (name === '@/lib/b1b2/contractions.mjs') return contractions;
      if (name === '@/lib/b1b2/diff') return { computeWordDiff: () => [] };
      if (name === '@/lib/curriculum/week-sentence-copy.mjs') return { sameSentenceWords };
      if (name === '@/lib/curriculum/answer-feedback.mjs') return { writingCapitalisationNote: () => null };
      // The phone sizing hook only reads a ref and adds a window listener.
      if (name === './useAutoGrow') return {
        SENTENCE_TEXTAREA_PHONE_ROWS: 4,
        useAutoGrowTextarea: () => () => {},
      };
      // The page's scripts are running here. Before that: early-typing.test.mjs.
      if (name === './ReadyBox') return { __esModule: true, default: ({ children }) => children, usePageReady: () => true };
      if (name === './useFeedbackScroll') return {
        useFeedbackScrollAfterCheck: () => ({ feedbackRef: { current: null }, requestFeedbackScroll: () => {} }),
      };
      if (name === '@/lib/curriculum/learner-messages.mjs') return {
        LEARNER_MESSAGES: { saveFailed: "Sorry, we couldn't save — please try again.", tryAgain: 'Try again', answerNotChanged: "You haven't changed your answer yet. Change something, then check again." },
        verdictLabel: (verdict) => verdict === 'correct' ? 'Correct' : verdict === 'nearly' ? 'Nearly' : 'Not quite',
        verdictTextClass: (verdict) => verdict === 'correct' ? 'text-emerald-900' : verdict === 'nearly' ? 'text-amber-900' : 'text-rose-900',
      };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return renderToStaticMarkup(React.createElement(exports.default, props));
}

const expectedVocabulary = [
  ['V1-S1', 'Write 1 sentence about something that was difficult at first but now feels normal.', 'I got used to ______ .', 'It took me a long time to get used to the cold weather.'],
  ['V1-S2', 'Write 1–2 sentences about a decision you made. Are you happy about it now?', "I've never regretted ______ .", 'The biggest challenge was finding a flat.'],
  ['V2-S1', 'Write 1 sentence about a plan you have for this year.', 'This year, I intend to ______ .', "I'm going to save money for a holiday."],
  ['V2-S2', "Write 1 sentence about something you're excited about.", "I'm really looking forward to ______ .", "I'm looking forward to the summer holidays."],
  ['V3-S1', 'Write 1 sentence about a rule for a shared flat.', 'We should arrange ______ .', 'We have to keep to a cleaning routine.'],
  ['V3-S2', 'Write 1 sentence about someone you know well.', 'I get on well with ______ because ______ .', "I don't get on with my upstairs neighbour, because he's very noisy."],
  ['V4-S1', 'Write 1 sentence about a place in your town. Say what is done or sold there.', '______ is sold at the local ______ .', 'Local cheese is made in the village near my town.'],
  ['V4-S2', 'Write 1 sentence to tell a visitor about a custom or tradition in your town.', "In my town, it's a tradition to ______ .", "It's a local custom to eat grapes at midnight on New Year's Eve."],
];

test('the task reminder and an already-shown v2 fix are each rendered once', () => {
  const prompt = 'Write 2 sentences about past habits.';
  const target = 'Use used to or would for a past habit.';
  const firstAnswer = 'I used play. Now I goes to school.';
  const secondAnswer = 'I used to play. Now I goes to school.';
  const html = renderPersonalSentenceBox({
    week: 1,
    id: 'W1-U1',
    prompt,
    kind: 'grammar-use-it',
    guidance: { pattern: 'used to or would + base verb', starters: [] },
    signedIn: true,
    initial: {
      first: { answer: firstAnswer, onTarget: false, feedback: { target, otherPoints: [], corrected: firstAnswer } },
      second: { answer: secondAnswer, onTarget: false, feedback: {
        target, otherPoints: [], corrected: secondAnswer, improved: 'You added “to”.', stillToFix: target,
      } },
      draft: null,
    },
  });
  assert.equal(html.split(prompt).length - 1, 1, 'the authored task prompt is not repeated in the help text');
  const secondStart = html.indexOf('aria-label="Your second version"');
  const secondEnd = html.indexOf('</section>', secondStart);
  const secondMarkup = html.slice(secondStart, secondEnd);
  assert.equal(secondMarkup.split(target).length - 1, 1, 'the remaining grammar reminder is not repeated as Still to fix');
  assert.match(secondMarkup, /What improved:/);
  assert.match(secondMarkup, /You added “to”\./);
  assert.doesNotMatch(secondMarkup, /Still to fix:/);
});

test('V1-S2 Nearly feedback points to its visible pattern without a one-sentence claim', () => {
  const item = vocabulary.items.find((entry) => entry.id === 'V1-S2');
  assert.ok(item);
  const answer = 'i never regret going';
  const html = renderPersonalSentenceBox({
    week: 1,
    id: 'V1-S2',
    prompt: item.prompt,
    kind: 'vocabulary-sentence',
    guidance: { pattern: item.pattern, starter: item.starter },
    signedIn: true,
    initial: {
      first: { answer, onTarget: false, feedback: {
        good: 'Use the pattern shown above.', corrected: answer, tip: '', verdict: 'nearly',
      } },
      second: null,
      draft: null,
    },
  });
  assert.match(html, /Nearly/);
  const patternMarkup = item.pattern.replaceAll("'", '&#x27;');
  assert.equal(html.split(patternMarkup).length - 1, 1, 'the authored pattern is visible once above the feedback');
  assert.match(html, /Use the pattern shown above\./);
  assert.doesNotMatch(html, /one sentence/i);
});

test('each Week 1–4 grammar model and item has its own plain-language support', () => {
  assert.deepEqual(grammar.weeks.map((entry) => entry.week), [1, 2, 3, 4]);
  for (const week of grammar.weeks) {
    const count = grammarSentenceCount(week.model);
    // Week 3's explicitly authored model contains four short sentences. The
    // learner's own answers and per-item examples remain two or three.
    assert.ok(week.week === 3 ? count === 4 : [2, 3].includes(count), `Unexpected Week ${week.week} model length`);
    const useIt = details.weeks.find((entry) => entry.number === week.week).grammar.practice.items.filter((item) => item.step === 'Use it');
    assert.deepEqual(week.items.map((item) => item.id), useIt.map((item) => item.id));
    for (const item of week.items) {
      assert.ok(item.pattern.trim());
      assert.doesNotMatch(item.pattern, /\b(?:noun|verb|gerund|participle)\b|-ing\b/i);
      assert.ok(item.starters.length >= 2 && item.starters.length <= 3);
      assert.equal(item.examples.length, 1);
      assert.ok([2, 3].includes(grammarSentenceCount(item.examples[0])));
    }
  }
});

test('each weekly model illustrates the week’s Use it target forms', () => {
  const [w1, w2, w3, w4] = grammar.weeks.map((entry) => entry.model);
  assert.match(w1, /used to/i);
  assert.match(w1, /since .* have /i);
  assert.match(w2, /going to/i);
  assert.match(w2, /I'm meeting/i);
  assert.match(w2, /if I had.*I would/i);
  assert.equal(w3, revisedWeek3Model);
  assert.match(w3, /have to.*mustn't.*don't have to/i);
  assert.equal((w3.match(/\?/g) ?? []).length, 1);
  assert.match(w4, /was built/i);
  assert.match(w4, /is sold/i);
  assert.match(w4, /quieter than/i);
  assert.match(w4, /friendliest/i);
});

test('vocabulary support preserves prompts, starters and second examples, with the revised V4-S2 first example', () => {
  assert.equal(vocabulary.status, 'pilot draft: second-teacher review pending');
  assert.equal(vocabulary.items.length, expectedVocabulary.length);
  for (const [id, prompt, starter, secondExample] of expectedVocabulary) {
    const item = vocabulary.items.find((entry) => entry.id === id);
    assert.equal(item?.prompt, prompt, id);
    assert.equal(item?.starter, starter, id);
    assert.equal(item?.examples.length, 2, id);
    assert.equal(item?.examples[1], secondExample, id);
    assert.doesNotMatch(item.pattern, /\b(?:noun|verb|gerund|participle)\b|-ing\b/i);
    const original = bank.weeks.flatMap((week) => week.yourSentence).find((entry) => entry.id === id);
    assert.equal(item.examples[0], id === 'V4-S2' ? revisedV4Example : original.model, id);
    assert.ok(original.onTargetWhen.trim(), `${id} must keep its existing marking criterion`);
    if (id === 'V4-S2') {
      assert.equal(original.onTargetWhen, "custom or tradition is used correctly, with a clear meaning, about the learner's own town");
      // The old private model is not the staged teaching example or a marking key.
      assert.equal(original.model, 'In my town, visitors are invited to join the summer festival in August.');
    }
  }
});

test('the third Week 2 second-conditional starter is updated without changing the other starters', () => {
  const item = grammar.weeks.find((week) => week.week === 2).items.find((entry) => entry.id === 'W2-U2');
  assert.deepEqual(item.starters, [
    'If I had a free year, I would ______ .',
    'I would also ______ .',
    'If I had more money, I would ______ .',
  ]);
});

test('vocabulary patterns keep the attachment’s wording except plain-language replacements for grammar terminology', () => {
  const patterns = {
    'V1-S1': 'get used to + something / doing something',
    'V1-S2': "I've never regretted + doing something  ·  The biggest challenge was + something",
    'V2-S1': "I intend to ...  ·  I'm going to ...",
    'V2-S2': "I'm looking forward to + something / doing something",
    'V3-S1': "We have to / We don't have to / We should ...  ·  with arrange or routine",
    'V3-S2': 'I get on (well) with + a person',
    'V4-S1': '______ is / are + sold, made, held, built…  ·  and use local',
    'V4-S2': "It's a tradition to ...  ·  It's a local custom to ...",
  };
  for (const item of vocabulary.items) assert.equal(item.pattern, patterns[item.id], item.id);
});

test('the learner projection includes guidance but neither examples nor marking criteria', () => {
  for (const week of bank.weeks) {
    const support = vocabulary.items.filter((entry) => entry.id.startsWith(`V${week.week}-`));
    const projected = projectVocabularyExercises(week, support);
    const json = JSON.stringify(projected);
    for (const item of support) {
      const learnerItem = projected.yourSentence.find((entry) => entry.id === item.id);
      assert.deepEqual(learnerItem, { id: item.id, prompt: item.prompt, pattern: item.pattern, starter: item.starter });
      for (const example of item.examples) assert.ok(!json.includes(example), `${item.id} example leaked before the tap`);
    }
    assert.ok(!json.includes('onTargetWhen'));
  }
});

test('copy detection matches whole examples at word boundaries, even with extra text', () => {
  const example = "I'm looking forward to the summer holidays.";
  assert.equal(copiesExample('  I’M looking forward to the summer holidays! ', [example]), true);
  assert.equal(copiesExample(`Example 2: ${example}`, [example]), true);
  assert.equal(copiesExample(`An example by an imaginary learner ${example}`, [example]), true);
  assert.equal(copiesExample("I'm looking forward to the summer holidays. I will go with my sister.", [example]), true);
  assert.equal(copiesExample(`This is a copy. ${example}`, [example]), true);
  assert.equal(copiesExample("I'm looking forward to the winter holidays.", [example]), false);
  assert.equal(copiesExample("I'm looking forward to summer.", [example]), false);
  assert.equal(copiesExample('I play footballer.', ['I play football.']), false);
  assert.equal(copiesExample('...', [example]), false);
  assert.equal(copiesExample('A personal answer.', ['...']), false);
});

test('grammar validation counts 2–3 sentences and notices unfinished starters', () => {
  assert.equal(grammarSentenceCount('I used to live in Leeds. I live in York now.'), 2);
  assert.equal(grammarSentenceCount('I met Dr. Jones. We still meet every week.'), 2);
  assert.equal(grammarSentenceCount('I used to play\nNow I walk'), 2);
  assert.equal(grammarSentenceCount('One sentence.'), 1);
  assert.equal(grammarSentenceCount('One. Two. Three. Four.'), 4);
  assert.equal(hasUnfilledStarter('I used to ______ . Now I walk.'), true);
  assert.equal(hasUnfilledStarter('I used to run. Now I walk.'), false);
});

/** `currentWeek`: a learner's stored week, null when it cannot be read, undefined for a visitor. */
function exampleRoute(currentWeek) {
  const source = read('src/app/api/week/sentence/example/route.ts');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports, URL,
    require(name) {
      if (name === 'next/server') return { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200, headers: init.headers ?? {} }) } };
      if (name === '@/utils/supabase/server') return { createServerSupabase: async () => ({
        auth: { getUser: async () => ({ data: { user: currentWeek === undefined ? null : { id: 'learner' } } }) },
      }) };
      if (name === '@/lib/curriculum/week-access') return weekAccess((_client, id) => {
        assert.equal(id, 'learner');
        return currentWeek === null ? null : { currentWeek, role: 'learner' };
      });
      if (name === '@/lib/curriculum/week-sentence-support') return { sentenceSupport: (week, id) => {
        if (id.startsWith(`W${week}-`)) return grammar.weeks.find((entry) => entry.week === week)?.items.find((entry) => entry.id === id) ?? null;
        if (id.startsWith(`V${week}-`)) return vocabulary.items.find((entry) => entry.id === id) ?? null;
        return null;
      } };
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return (query) => exports.GET({ url: `https://test.invalid/api/week/sentence/example?${query}` });
}

test('the example route gives no example of a week that is not open', async () => {
  const items = [
    ...grammar.weeks.flatMap((week) => week.items.map((item) => ({ week: week.week, id: item.id }))),
    ...vocabulary.items.map((item) => ({ week: Number(item.id[1]), id: item.id })),
  ];
  assert.deepEqual([...new Set(items.map((item) => item.week))].sort(), [1, 2, 3, 4]);
  for (const currentWeek of [undefined, 1, 2, 3, 4]) {
    const get = exampleRoute(currentWeek);
    for (const { week, id } of items) {
      const reply = await get(`week=${week}&id=${id}&number=1&currentWeek=4`);
      if (week <= (currentWeek ?? 1)) assert.equal(typeof reply.body.example, 'string', `${currentWeek}: ${id}`);
      else assert.equal(JSON.stringify([reply.status, reply.body]), '[403,{"error":"This week is not open yet."}]', `${currentWeek}: ${id}`);
    }
  }
  const unknown = await exampleRoute(null)('week=2&id=V2-S1&number=1');
  assert.equal(JSON.stringify([unknown.status, unknown.body]), '[503,{"error":"Could not check your progress."}]');
});

test('the example route reveals only the requested example for the correct week and item', async () => {
  const get = exampleRoute(4);
  const first = await get('week=1&id=V1-S1&number=1');
  const second = await get('week=1&id=V1-S1&number=2');
  assert.equal(first.body.example, vocabulary.items[0].examples[0]);
  assert.equal(second.body.example, vocabulary.items[0].examples[1]);
  assert.deepEqual(Object.keys(first.body), ['example']);
  assert.equal((await get('week=4&id=V4-S2&number=1')).body.example, revisedV4Example);
  assert.equal((await get('week=4&id=V4-S2&number=2')).body.example, "It's a local custom to eat grapes at midnight on New Year's Eve.");
  assert.equal((await get('week=1&id=W1-U1&number=1')).body.example, grammar.weeks[0].items[0].examples[0]);
  assert.equal((await get('week=1&id=W1-U1&number=2')).status, 404);
  assert.equal((await get('week=2&id=V1-S1&number=1')).status, 404);
  assert.equal((await get('week=1&id=V1-S1&number=3')).status, 404);
});

/**
 * The box's own reaction to each reply the route can send.
 *
 * Rendering the component cannot reach `check()`, so this renders it through a
 * tiny hook harness: `useState` keeps state in a store, `renderToStaticMarkup`
 * draws the markup, and a click on Check is dispatched to the real handler.
 */
function mountPersonalSentenceBox(props) {
  const compiled = ts.transpileModule(read('components/b1b2/PersonalSentenceBox.tsx'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const hooks = [];
  let cursor = 0;
  // The component calls `fetch` from its own context, so the reply has to be
  // handed to that context rather than to this module's global.
  let reply = null;
  let sent = 0;
  const react = {
    ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      const slot = hooks[index];
      return [slot.value, (next) => {
        slot.value = typeof next === 'function' ? next(slot.value) : next;
      }];
    },
    useRef(initial) {
      const index = `ref:${cursor++}`;
      if (!(index in hooks)) hooks[index] = { current: initial };
      return hooks[index];
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    fetch: async () => { sent += 1; return reply; },
    require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return ReactJsxRuntime;
      if (name === '@/lib/curriculum/week-tasks.mjs') return { ACTION_BUTTON_CLASS: 'action-button' };
      if (name === '@/lib/b1b2/contractions.mjs') return contractions;
      if (name === '@/lib/b1b2/diff') return { computeWordDiff: () => [] };
      if (name === '@/lib/curriculum/week-sentence-copy.mjs') return { sameSentenceWords };
      if (name === '@/lib/curriculum/answer-feedback.mjs') return { writingCapitalisationNote: () => null };
      // The real hook measures a browser textarea; these server-rendered
      // handler tests exercise feedback state, not layout or window listeners.
      if (name === './useAutoGrow') return {
        SENTENCE_TEXTAREA_PHONE_ROWS: 4,
        useAutoGrowTextarea: () => () => {},
      };
      // The page's scripts are running here. Before that: early-typing.test.mjs.
      if (name === './ReadyBox') return { __esModule: true, default: ({ children }) => children, usePageReady: () => true };
      if (name === './useFeedbackScroll') return {
        useFeedbackScrollAfterCheck: () => ({ feedbackRef: { current: null }, requestFeedbackScroll: () => {} }),
      };
      if (name === '@/lib/curriculum/learner-messages.mjs') return {
        LEARNER_MESSAGES: { saveFailed: "Sorry, we couldn't save — please try again.", tryAgain: 'Try again', answerNotChanged: "You haven't changed your answer yet. Change something, then check again." },
        verdictLabel: (verdict) => verdict === 'correct' ? 'Correct' : verdict === 'nearly' ? 'Nearly' : 'Not quite',
        verdictTextClass: () => '',
      };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  const render = () => {
    cursor = 0;
    return renderToStaticMarkup(React.createElement(exports.default, props));
  };
  /** Press Check with this reply and return the markup the box draws afterwards. */
  const check = async (nextReply) => {
    reply = nextReply;
    cursor = 0;
    const tree = exports.default(props);
    const buttons = [];
    (function walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      if (node.type === 'button') buttons.push(node);
      walk(node.props?.children);
    }(tree));
    const button = buttons.find((node) => node.props.children === 'Check');
    assert.ok(button, 'the box renders a Check button');
    assert.equal(button.props.disabled, false, 'the button accepts the press this test simulates');
    button.props.onClick();
    // The handler awaits one fetch; let its continuations settle.
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    return render();
  };
  return { render, check, sent: () => sent };
}

test('a rejected check shows the route’s own explanation, not a failed save', async () => {
  const prompt = grammar.weeks[0].items[0].prompt ?? 'Write 2 sentences about past habits.';
  const box = mountPersonalSentenceBox({
    week: 1,
    id: 'W1-U1',
    prompt,
    kind: 'grammar-use-it',
    guidance: { pattern: 'used to or would + base verb', starters: [] },
    signedIn: true,
    initialAnswer: 'I used play tennis.',
  });
  assert.match(box.render(), /Your answer/, 'the box starts editable');

  // 1. A sentence count the task does not accept: a 400 that says how many
  //    sentences to write.
  let html = await box.check({
    ok: false,
    status: 400,
    json: async () => ({ error: 'Write 2 sentences. You wrote 1.' }),
  });
  assert.match(html, /Write 2 sentences\. You wrote 1\./);
  assert.doesNotMatch(html, /couldn/, 'a rejection with a reason is not a failed save');

  // 2. A copied example is a suggestion, not an error at all.
  html = await box.check({
    ok: true,
    status: 200,
    json: async () => ({ copiedExample: true, message: 'Try to use your own ideas for this task.' }),
  });
  assert.match(html, /Try to use your own ideas for this task\./);
  assert.doesNotMatch(html, /couldn/, 'a rejection with a reason is not a failed save');
  assert.doesNotMatch(html, /role="alert"/, 'a copied example is a suggestion, not an alert');

  // 3. A 503 that carries its own explanation keeps that explanation.
  html = await box.check({
    ok: false,
    status: 503,
    json: async () => ({ error: 'We could not check your sentence. Please try again.' }),
  });
  assert.match(html, /We could not check your sentence\. Please try again\./);
  assert.doesNotMatch(html, /couldn/, 'a rejection with a reason is not a failed save');

  // 4. Only a reply with no explanation of its own falls back to the neutral
  //    save message, so the alert is never blank.
  html = await box.check({ ok: false, status: 503, json: async () => ({}) });
  assert.match(html, /role="alert"[^>]*>Sorry, we couldn/, 'the generic message is still shown when there is nothing else');
  assert.match(html, /try again/);
});

test('a saved check still replaces the editor with the checked version', async () => {
  const answer = 'I used to play tennis. Now I swim every week.';
  const box = mountPersonalSentenceBox({
    week: 1,
    id: 'W1-U1',
    prompt: 'Write 2 sentences about past habits.',
    kind: 'grammar-use-it',
    guidance: { pattern: 'used to or would + base verb', starters: [] },
    signedIn: true,
    initialAnswer: answer,
  });
  const html = await box.check({
    ok: true,
    status: 200,
    json: async () => ({
      onTarget: true,
      first: { answer, onTarget: true, feedback: { target: 'Good.', otherPoints: [], corrected: answer } },
      second: null,
      addedToReview: false,
    }),
  });
  assert.match(html, /Your first version/);
  assert.match(html, /Your sentence is correct\./);
  assert.doesNotMatch(html, /role="alert"/);
});

test('the same answer again is not sent, and the box says so', async () => {
  const answer = 'I used live in Leeds. Now I live in Bath.';
  const first = { answer, onTarget: false, feedback: { target: 'Add to.', otherPoints: [], corrected: answer } };
  for (const draft of [answer, 'i used  live in leeds now i live in bath']) {
    const box = mountPersonalSentenceBox({
      week: 1, id: 'W1-U1', prompt: 'Write 2 sentences.', kind: 'grammar-use-it', guidance: { pattern: 'used to', starters: [] },
      signedIn: true, initial: { first, second: null, draft },
    });
    const html = await box.check({ ok: true, status: 200, json: async () => ({}) });
    assert.equal(box.sent(), 0);
    assert.match(html, /haven(?:'|&#x27;)t changed your answer yet\. Change something, then check again\./);
    assert.doesNotMatch(html, /role="alert"/);
  }
});

test('after the last check the box shows the corrected version and, when needed, one good answer', () => {
  const version = (answer, feedback) => ({ answer, onTarget: false, feedback: { otherPoints: [], ...feedback } });
  const html = renderPersonalSentenceBox({
    week: 1, id: 'W1-U2', prompt: 'Write 2 sentences.', kind: 'grammar-use-it', guidance: { pattern: 'since', starters: [] }, signedIn: true,
    initial: { first: version('A.', { target: 'T.', corrected: 'A.' }), second: version('B.', { target: 'T.', corrected: 'B.', example: 'Since I moved, I have met people.' }), draft: null },
  });
  assert.match(html, /One good answer: <\/strong>Since I moved, I have met people\./);
});

/**
 * Check 2 of the hotfix review: the number a learner reads must be the rule the
 * checker applies. The prompt is the only place the count is stated, so a task
 * that says "2 sentences" while the data asks for three would refuse a learner
 * who did exactly what they were told.
 */
test('every Use it prompt states the sentence count the checker enforces', () => {
  const stated = (prompt) => {
    const match = /(\d+)(?:\s*[–-]\s*(\d+))?\s+(?:sentences?|questions?)/i.exec(prompt ?? '');
    return match ? `${match[1]}-${match[2] ?? match[1]}` : null;
  };
  // The authored prompt the learner sees, from the same bundle the page renders.
  const prompts = new Map();
  for (const week of details.weeks) {
    for (const item of week.grammar.practice.items) {
      if (item.step === 'Use it') prompts.set(item.id, item.prompt);
    }
  }
  const cases = [
    ...grammar.weeks.flatMap((week) => week.items.map((item) => ({ ...item, kind: 'grammar' }))),
    ...vocabulary.items.map((item) => ({ ...item, kind: 'vocabulary' })),
  ];
  assert.equal(cases.length, 16, 'Weeks 1–4 have eight grammar and eight vocabulary sentence tasks');
  for (const item of cases) {
    const prompt = item.prompt ?? prompts.get(item.id);
    assert.ok(prompt, `${item.id} has a prompt`);
    const rule = `${item.sentenceCount.min}-${item.sentenceCount.max}`;
    assert.equal(stated(prompt), rule, `${item.id} prompt "${prompt}" must state ${rule}`);
    // The example a learner may copy is itself a valid answer for the task.
    for (const example of item.examples) {
      const count = grammarSentenceCount(example);
      assert.ok(count >= item.sentenceCount.min && count <= item.sentenceCount.max,
        `${item.id} example has ${count} sentences, outside the ${rule} rule`);
    }
  }
});
