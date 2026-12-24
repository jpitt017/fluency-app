import * as extraWords from '../../lib/curriculum/extra-words.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { projectReadingSupport } from '../../lib/curriculum/reading-support.mjs';
import { projectSupport } from '../../lib/curriculum/listening-support.mjs';
import { inputSupportIssues } from '../../lib/curriculum/input-support-check.mjs';
import { choiceFeedbackLines } from '../../lib/curriculum/input-choice-feedback.mjs';
import { inputFeedback, restoreInputAnswer } from '../../lib/curriculum/input-feedback.mjs';
import { markInputAnswer } from '../../lib/curriculum/input-marking.mjs';
import * as inputUi from '../../lib/curriculum/week-input-ui.mjs';
import * as endScreen from '../../lib/curriculum/end-screen.mjs';
import * as optionState from '../../lib/curriculum/option-state.mjs';
import * as tasks from '../../lib/curriculum/week-tasks.mjs';
import * as feedbackLines from '../../lib/curriculum/feedback-lines.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import * as wordText from '../../lib/curriculum/word-text.mjs';
import * as learnerInstructions from '../../lib/curriculum/learner-instructions.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const base = 'supabase-b1-b2/content/curriculum/';
const details = json(`${base}weeks-01-04-details.json`);
const content = Object.fromEntries(['reading', 'listening'].map((skill) => [skill, json(`${base}${skill}-support-weeks-01-04.json`)]));
const reasons = json('lib/curriculum/input-reasons.json');
const require = createRequire(import.meta.url);
const cache = {};
function component(name) {
  if (cache[name]) return cache[name];
  const compiled = ts.transpileModule(read(`components/b1b2/${name}.tsx`), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, console, require: (id) => {
    if (id === 'react' || id === 'react/jsx-runtime') return require(id);
    if (id === 'next/navigation') return { useRouter: () => ({ refresh() {} }) };
    if (id === 'next/link' || id === 'lucide-react') return require(id);
    if (id.endsWith('/option-state.mjs')) return optionState;
    if (id.endsWith('/end-screen.mjs')) return endScreen;
    if (id.endsWith('/extra-words.mjs')) return extraWords;
    if (id.endsWith('/deletion-epoch.mjs')) return { DELETION_EPOCH_HEADER: 'x-epoch', browserDeletionGeneration: () => '' };
    if (id === './usePracticeNavigation') return { usePracticeNavigation: () => ({ sectionRef: { current: null }, stepHeadingRef: { current: null }, focusStep() {} }) };
    if (id === './ListeningTrialPlayer') return { __esModule: true, default: ({ children }) => children };
    if (id.endsWith('/week-input-ui.mjs')) return inputUi;
    if (id.endsWith('/word-text.mjs')) return wordText;
    if (id.endsWith('/usage-messages.mjs')) return { DAILY_LIMIT_TEXT: '' };
    if (id.endsWith('/feedback-lines.mjs')) return feedbackLines;
    if (id.endsWith('/week-tasks.mjs')) return tasks;
    if (id.endsWith('/learner-messages.mjs')) return learnerMessages;
    if (id.endsWith('/learner-instructions.mjs')) return learnerInstructions;
    if (id.endsWith('/input-choice-feedback.mjs')) return { choiceFeedbackLines };
    if (id === './PracticeItemPager') return { __esModule: true, default: ({ items }) => React.createElement('div', null, items.map((item) => React.createElement('div', { key: item.id }, item.content))) };
    if (id === './FeedbackBits') return { CorrectSentence: () => null, DiffSentence: () => null, TryLabel: () => null };
    if (id === './useFeedbackScroll') return {
      useFeedbackScroll: () => ({ scrollFeedbackIntoView() {} }),
      useFeedbackScrollAfterCheck: () => ({ feedbackRef: { current: null }, requestFeedbackScroll() {} }),
    };
    if (id.endsWith('/highlight-dedupe.mjs')) return { dedupeHighlights: (segments) => segments };
    return component(id.split('/').at(-1));
  } });
  cache[name] = exports;
  return exports;
}
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));
const plain = (html) => html.replace(/<[^>]*>/g, '').replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

for (const week of [1, 2, 3, 4]) {
  test(`Week ${week}: Before, all bilingual words, After, noticing and single transcript legend render`, () => {
    const readingWeek = details.reading.weeks.find((row) => row.week === week);
    const listeningWeek = details.listening.weeks.find((row) => row.week === week);
    const r = projectReadingSupport(content.reading, week, { text: readingWeek.text });
    const l = projectSupport(content.listening, week, { script: listeningWeek.script });
    for (const [skill, source] of [['reading', readingWeek.text], ['listening', listeningWeek.script]]) {
      const support = content[skill].weeks.find((row) => row.week === week);
      assert.deepEqual(inputSupportIssues(support, source, skill), []);
    }
    const R = component('ReadingSupport');
    const L = component('ListeningSupport');
    const beforeR = plain(render(R.ReadingBeforeQuestions, { support: r }));
    const beforeL = plain(render(L.ListeningBeforePlayer, { support: l }));
    assert.ok(beforeR.includes('Before you read') && beforeR.includes(r.before));
    assert.ok(beforeL.includes('Before you listen') && beforeL.includes(l.before));
    for (const [projection, before] of [[r, beforeR], [l, beforeL]]) {
      assert.ok(projection.wordsToKnow.length >= 4 && projection.wordsToKnow.length <= 6);
      for (const word of projection.wordsToKnow) {
        for (const value of [word.word, word.meaning, word.es]) assert.ok(before.includes(value), value);
      }
    }
    const markedText = render(R.ReadingText, { support: r });
    for (const word of r.wordsToKnow) {
      assert.ok(r.text.some((s) => s.known && s.text.toLowerCase() === word.term.toLowerCase()), word.word);
    }
    assert.ok(markedText.includes('data-word-to-know'));
    assert.equal(r.text.map((s) => s.text).join(''), readingWeek.text);
    const afterR = plain(render(R.ReadingAfterQuestions, {
      week,
      reading: { support: r, answered: 0, total: 10, questionsAnswered: false },
      signedIn: false,
      reflectionSupported: false,
      initialReflection: '',
    }));
    assert.ok(afterR.includes(r.after) && afterR.includes(r.noticeForTask));
    assert.ok(afterR.includes('After you read') && afterR.includes("isn't marked"));
    assert.ok(afterR.includes('Sign in to save this reflection across devices.'));
    const afterL = plain(render(L.ListeningAfterQuestions, {
      week,
      listening: { support: l, answered: 10, total: 10, transcriptUnlocked: true },
      signedIn: false,
      reflectionSupported: false,
      initialReflection: '',
    }));
    assert.ok(afterL.includes(l.after) && afterL.includes(l.noticing));
    assert.ok(afterL.includes('After you listen') && afterL.includes('Find and underline'));
    assert.ok(afterL.includes('Optional — say your answer aloud or type it below. It isn\'t marked.'));
    assert.ok(afterL.includes('Sign in to save this reflection across devices.'));
    assert.equal(afterL.split('Tap an amber word').length - 1, 1);
    assert.equal(afterL.split('Read the transcript to check words and find phrases.').length - 1, 1);
    assert.ok(afterL.includes('Choose one phrase and use it in your speaking recording this week.'));
    const locked = plain(render(L.ListeningAfterQuestions, { week, listening: { support: { ...l, transcript: null, glosses: null, glossCheck: null }, answered: 0, total: 10, transcriptUnlocked: false } }));
    assert.ok(!locked.includes('Tap an amber word') && !locked.includes('Read the transcript to check words'));
  });
}

test('every choice renders verdict, answer and one capitalised quote for right, wrong and restored marks', () => {
  const Task = component('WeekInputTask').default;
  for (const skill of ['reading', 'listening']) for (const week of details[skill].weeks) for (const item of week.questions.filter((q) => q.options.length)) {
    const reviewed = reasons.items.find((r) => r.id === item.id);
    const key = /^(True|False)\s*\(/.exec(item.key)?.[1] ?? item.key;
    for (const answer of [key, item.options.find((o) => o !== key)]) {
      const marked = inputFeedback({ item, marked: markInputAnswer(item, answer), answer, tries: 1, authoredReason: reviewed.reason, sourceLine: reviewed.sourceLine });
      const restored = restoreInputAnswer(item, { answer, correct: marked.correct }, reviewed);
      for (const feedback of [marked, restored]) {
        const html = plain(render(Task, { week: week.week, skill, questions: [item], available: true, signedIn: true, initiallyAnswered: { [item.id]: feedback } }));
        const feedbackText = html.slice(html.indexOf(marked.correct ? 'Correct.' : 'Not quite.'));
        assert.ok(feedbackText.includes(`Correct answer: ${key}`), item.id);
        const quotes = [...feedbackText.matchAll(/“([^”]+)”/g)];
        assert.equal(quotes.length, 1, item.id);
        assert.match(quotes[0][1], /^\p{Lu}/u, item.id);
        const quoted = quotes[0][1].toLowerCase();
        assert.equal(feedbackText.toLowerCase().split(quoted).length - 1, 1, `${item.id}: quote not repeated`);
      }
    }
  }
});

test('generic projections and word validation apply to a future week, not just the four written weeks', () => {
  for (const skill of ['reading', 'listening']) {
    const authored = structuredClone(content[skill].weeks[0]);
    authored.week = 17;
    const source = details[skill].weeks[0][skill === 'reading' ? 'text' : 'script'];
    const projection = skill === 'reading' ? projectReadingSupport({ weeks: [authored] }, 17, { text: source }) : projectSupport({ weeks: [authored] }, 17, { script: source });
    assert.equal(projection.before, authored.before);
    assert.equal(projection.after, authored.after);
    assert.deepEqual(inputSupportIssues(authored, source, skill), []);
    authored.wordsToKnow[0].term = skill === 'reading' ? 'miss' : 'realised';
    assert.ok(inputSupportIssues(authored, source, skill).some((s) => s.includes('overlaps a gloss check')));
  }
});

test('unquoted evidence and repeated reason/whyNot do not add extra copies of a quote', () => {
  const sourceLine = 'the first challenge was the weather';
  assert.deepEqual(choiceFeedbackLines({ reason: `The text says ${sourceLine}.`, sourceLine }), ['The text says “The first challenge was the weather”.']);
  const reason = '“the first challenge was the weather”';
  assert.deepEqual(choiceFeedbackLines({ reason, whyNot: reason, sourceLine }), ['“The first challenge was the weather”']);
  assert.equal(choiceFeedbackLines({ reason: `${reason} ${reason}`, sourceLine }).join(' ').match(/first challenge/g).length, 1);
});
