import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import {
  LEARNER_MESSAGES,
  VERDICT_STYLE,
  contrastRatio,
  verdictSentence,
  verdictLabel,
  verdictTextClass,
} from '../../lib/curriculum/learner-messages.mjs';

const read = (path) => readFileSync(resolve(path), 'utf8');

// Six messages for a mark and a save, and the ones for an answer without a mark.
test('the shared module holds exactly the one set of messages', () => {
  assert.deepEqual(LEARNER_MESSAGES, {
    correct: 'Correct',
    nearly: 'Nearly',
    notQuite: 'Not quite',
    tryAgain: 'Try again',
    answerNotChanged: "You haven't changed your answer yet. Change something, then check again.",
    saved: 'Saved ✓',
    saveFailed: "Sorry, we couldn't save — please try again.",
    unchecked: "We couldn't check your answer.",
    sameAsQuestion: 'This is the same as the question. Use the words in brackets.',
    otherWords: 'This is correct English, but use the words in brackets.',
    otherWordsOrMeaning: 'This is correct English, but use the words in brackets and keep the meaning.',
    otherForm: 'This is correct English, but we practise another form here.',
    otherOrder: 'This is correct English, but use the words in the question.',
    otherMeaning: 'This is correct English, but keep the meaning of the sentence above.',
    otherParticiple: 'This is correct English, but use the past participle here.',
  });
});

test('the verdict sentences are composed from those messages only', () => {
  assert.equal(verdictLabel('correct'), 'Correct');
  assert.equal(verdictLabel('nearly'), 'Nearly');
  assert.equal(verdictLabel('wrong'), 'Not quite');
  assert.equal(verdictLabel('retry'), 'Not quite');
  assert.equal(verdictSentence('correct'), 'Correct.');
  assert.equal(verdictSentence('correct', { withHelp: true }), 'Correct with help.');
  assert.equal(verdictSentence('nearly'), 'Nearly.');
  assert.equal(verdictSentence('wrong'), 'Not quite.');
  assert.equal(verdictSentence('wrong', { retry: true }), 'Not quite. Try again.');
  assert.equal(verdictSentence('nearly', { retry: true }), 'Nearly. Try again.');
});

test('the three verdict colours meet WCAG AA on their own panel and on white', () => {
  // 4.5:1 is AA for normal-size body text; these verdicts are text-sm.
  for (const [name, style] of Object.entries(VERDICT_STYLE)) {
    assert.ok(contrastRatio(style.text, style.surface) >= 4.5, `${name} on its panel: ${contrastRatio(style.text, style.surface).toFixed(2)}`);
    assert.ok(contrastRatio(style.text, '#ffffff') >= 4.5, `${name} on white: ${contrastRatio(style.text, '#ffffff').toFixed(2)}`);
  }
  // Correct, Nearly and Not quite never share a colour.
  const colours = new Set(Object.values(VERDICT_STYLE).map((style) => style.text));
  assert.equal(colours.size, 3);
  assert.equal(verdictTextClass('wrong'), 'text-rose-900');
  assert.equal(verdictTextClass('nearly'), 'text-amber-900');
  assert.equal(verdictTextClass('correct'), 'text-emerald-900');
});

/**
 * Every learner page, every component it renders, and the routes that answer
 * them. Teacher-only screens are excluded: their wording was never part of the
 * learner review.
 */
function learnerFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(resolve(dir))) {
      const full = `${dir}/${entry}`;
      if (statSync(resolve(full)).isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(?:tsx|ts|mjs)$/.test(entry)) continue;
      if (/Teacher/i.test(entry)) continue;
      if (full.startsWith('components/curriculum/')) continue;
      if (full.startsWith('src/app/teacher/')) continue;
      if (full.startsWith('src/app/api/teacher/')) continue;
      files.push(full);
    }
  };
  walk('lib/curriculum');
  walk('lib/b1b2');
  walk('components/b1b2');
  walk('components/labs');
  walk('src/app/api');
  files.push(
    'src/app/dashboard/page.tsx',
    'src/app/review/page.tsx',
    'src/app/portfolio/page.tsx',
    'src/app/privacy/page.tsx',
    'src/app/login/LoginForm.tsx',
    'src/app/onboarding/placement/page.tsx',
    'src/app/week/[n]/page.tsx',
    'src/app/week/[n]/[task]/page.tsx',
    'src/app/labs/page.tsx', 'src/app/labs/[tool]/page.tsx',
    'src/app/offline/page.tsx',
  );
  return [...new Set(files)].filter((file) => !/node_modules/.test(file));
}

/**
 * Wordings that were written by a page instead of the shared module. Matched
 * against whole rendered strings only, so teaching prose ("Nearly. Ate is the
 * past simple…") and labels ("Correct answer") are not affected.
 */
const OWN_WORDING = [
  [/^(?:✓\s*)?Correct[!.](?:\s*with help[!.])?$/, 'Correct / Correct with help'],
  [/^(?:✓\s*)?Correct with help[!.]?$/, 'Correct with help'],
  [/^(?:✓\s*)?Correct[!.]?$/, 'Correct'],
  [/^Nearly[!.]?$/, 'Nearly'],
  [/^Not quite[!.]?(?:\s*Try again[.!])?$/, 'Not quite / Try again'],
  [/^Try again[!.]?$/, 'Try again'],
  [/^(?:✓\s*)?Saved[!.]?(?:\s*✓)?$/, 'Saved ✓'],
  [/^(?:We\s+)?[Cc]ould\s*n[o']t\s+save\b.*$/, "Sorry, we couldn't save"],
  [/^Save failed[!.]?$/, 'Save failed'],
  [/^Not saved\b.*$/, 'Not saved'],
];

/** Rendered text in a JSX/TS file: JSX text, plus string literals in JSX. */
function renderedStrings(file) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  const push = (node, text) => {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized) return;
    found.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, text: normalized });
  };
  const walk = (node) => {
    if (ts.isJsxText(node)) push(node, node.text);
    if (ts.isStringLiteral(node) && !ts.isImportDeclaration(node.parent) && !ts.isImportTypeNode(node.parent)
      && !ts.isPropertyAccessExpression(node.parent) && !ts.isElementAccessExpression(node.parent)) {
      // Route payloads are learner copy too; class names and keys are not.
      const isRouteError = ts.isPropertyAssignment(node.parent) && node.parent.name.getText(source) === 'error';
      const isVisible = ts.isJsxExpression(node.parent) || ts.isConditionalExpression(node.parent)
        || ts.isParenthesizedExpression(node.parent) || isRouteError;
      if (isVisible) push(node, node.text);
    }
    if (ts.isNoSubstitutionTemplateLiteral(node)) push(node, node.text);
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

test('no learner page writes its own wording for a shared state', () => {
  const violations = [];
  for (const file of learnerFiles()) {
    if (file === 'lib/curriculum/learner-messages.mjs') continue;
    for (const { line, text } of renderedStrings(file)) {
      for (const [pattern, label] of OWN_WORDING) {
        if (pattern.test(text)) violations.push(`${relative(process.cwd(), resolve(file))}:${line}: ${label} must come from learner-messages.mjs — found "${text}"`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('the pages that render a verdict use the shared verdict component', () => {
  for (const file of [
    'components/b1b2/GrammarPractice.tsx',
    'components/b1b2/VocabularyPractice.tsx',
    'components/b1b2/GapText.tsx',
    'components/b1b2/SentenceBox.tsx',
    'components/b1b2/ParticipleSession.tsx',
    'components/b1b2/WeekInputTask.tsx',
    'components/b1b2/ListeningSupport.tsx',
    'components/b1b2/ReviewExtraPractice.tsx',
    'components/b1b2/FixMistakesPanel.tsx',
  ]) {
    assert.match(read(file), /VerdictLabel|verdictSentence/, `${file} does not use the shared verdict wording`);
  }
  // A wrong reading or listening choice is "Not quite" in amber: choices are
  // final, not errors, so the panel never takes the rose error colour.
  for (const file of ['components/b1b2/WeekInputTask.tsx', 'components/b1b2/ListeningSupport.tsx']) {
    assert.doesNotMatch(read(file), /border-rose-300/, `${file} colours a wrong choice as an error`);
  }
  assert.match(read('components/b1b2/PracticeFeedback.tsx'), /SaveStatus/);
});

test('every route that refuses a save returns the one apology', () => {
  for (const file of [
    'src/app/api/week/grammar/mark/route.ts',
    'src/app/api/week/input/mark/route.ts',
    'src/app/api/week/vocabulary/mark/route.ts',
    'src/app/api/week/reading/gloss/route.ts',
    'src/app/api/week/listening/gloss/route.ts',
    'src/app/api/week/speaking/capture/route.ts',
  ]) {
    const route = read(file);
    assert.match(route, /LEARNER_MESSAGES\.saveFailed/, `${file} still crafts its own save-failure line`);
    assert.doesNotMatch(route, /error: '[^']*[Cc]ould not save/, `${file} still has a hand-written save failure`);
  }
});
