/** Part 3 feedback: one main piece of advice, and the other ideas together once. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { buildPart3Feedback } from '../../lib/b1b2/part3-feedback.mjs';
import { part3MoreIdeas } from '../../lib/b1b2/speaking-plan.mjs';
import { DEFAULT_SPEAKING_TIP } from '../../lib/b1b2/spoken-display.mjs';
import { discussAndDecideForWeek } from '../../lib/curriculum/discuss-decide.mjs';

const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

/** The real card. More feedback is a <main> here, so a test can see what is inside it. */
function loadCard() {
  const exported = {};
  const { outputText } = ts.transpileModule(readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const none = { __esModule: true, default: () => null };
  const stubs = {
    './BritishAudioButton': none, './ImprovedAnswerCard': none, './TalkTimer': none,
    './useRecordingSignal': { useAnnounceRecording() {} },
    './useLocalRecordingUrl': { useLocalRecordingUrl: () => ({ url: null, keep() {} }) },
    './FeedbackBits': { SoundTip: ({ text }) => text },
    '@/components/b1b2/MoreFeedbackSection': { __esModule: true, default: ({ children }) => React.createElement('main', null, children) },
  };
  runInNewContext(outputText, { exports: exported, require: (name) => stubs[name] ?? require(name.replace(/^@\//, '../../')) });
  return exported.default;
}
const Card = loadCard();
const plain = (html) => html.replace(/<\/(?:p|li|h4)>/g, '\n').replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'").replaceAll('&quot;', '"');
/** What is on the first screen, and what is in More feedback. */
function render(feedback) {
  const html = renderToStaticMarkup(React.createElement(Card, { feedback, weekNumber: 1 }));
  const [first, more] = html.split('<main>');
  return { html, first: plain(first), more: plain(more) };
}
const times = (text, part) => text.split(part).length - 1;

const OPTIONS = ['do it online from home', 'do it in person with a group'];
const PARTNER = "That's a good point, but it can be boring.";
const talk = (...turns) => turns.flatMap((content) => [{ role: 'assistant', content: PARTNER }, { role: 'user', content }]);
/** The row the evaluate route saves: the advice is in the score cards too. */
function saved(turns, { nextStep, interaction } = {}) {
  const part3Feedback = buildPart3Feedback({ conversation: talk(...turns), options: OPTIONS });
  const main = nextStep === undefined ? part3Feedback.nextStep : nextStep;
  const area = { score: 3, strength: '', improvement: '' };
  return {
    transcript: turns.join(' '), improvedResponse: '', highlights: [], nextStep: main, part3Feedback: { ...part3Feedback, nextStep: main },
    interaction: interaction ?? { followUp: part3Feedback.questionsAsked > 0, disagreement: true },
    areas: { grammar_and_vocabulary: area, pronunciation: null, discourse_management: { ...area, improvement: part3Feedback.discourseTip }, interactive_communication: { ...area, improvement: main } },
  };
}
const A = saved(['I think we can do it online from home.', 'I think the group is nice. So, shall we go with the group?']);
const B = saved(['I think we can do it online from home. Or we can do it in person with a group.', 'OK, I agree. The group is the best.']);

test('example A, decision checked: one main advice, then the praise, then the other ideas', () => {
  const { first, more, html } = render(A);
  assert.match(first, /One thing to try next time\nAsk for your partner’s opinion more often/);
  assert.equal(times(html, 'One thing to try next time</h4>'), 1);
  assert.equal(times(plain(html), 'Ask for your partner’s opinion'), 1, 'the score card does not say it again');
  assert.match(more, /^Talking with your partner\nYou used: “I think” and “So, shall we go with”\.\nFrom your turns: You asked 1 question\. You talked about doing it online from home and doing it in person with a group\. You checked the decision with your partner\.\nYou asked your partner a follow-up question — that kept the conversation going\.\nYou answered your partner's disagreement and kept the discussion friendly\.\nMore ideas for next time\nYou said “I think we can do it online from home”\. You can also say “That's a good point, but we can do it online from home\.”\nSay which option suits the goal best and give one short reason\.\n/);
  assert.equal(times(more.toLowerCase(), 'say which option suits the goal best'), 1);
  assert.doesNotMatch(more, /→|Try next time:|Tip:/);
});

test('example B, decision not checked: the advice to check it is there once', () => {
  const { first, more, html } = render(B);
  assert.match(first, /One thing to try next time\nBefore you finish, suggest one choice and check that your partner agrees/);
  assert.equal(times(plain(html), 'shall we go with'), 1);
  assert.doesNotMatch(more, /heck the decision|checked the decision|→/);
  assert.match(more, /More ideas for next time\nSay which option suits the goal best and give one short reason\.\n/);
});

test('no other idea: no "More ideas for next time" heading, and the praise stays', () => {
  const feedback = saved(['I think online is best. Why? What do you think?', 'So, shall we go with the group?']);
  feedback.part3Feedback.phraseLine = '';
  feedback.part3Feedback.discourseTip = 'Next time, give one short reason.';
  assert.match(feedback.nextStep, /^Give a reason every time/);
  const { more } = render(feedback);
  assert.doesNotMatch(more, /More ideas for next time/);
  assert.match(more, /Talking with your partner\n[^]*You asked your partner a follow-up question/);
});

test('an idea is left out only when it repeats another one', () => {
  const base = { decisionChecked: true, phraseLine: "Try next time: “It is good because it is cheap” → “That's a good point, but it is good because it is cheap.”", discourseTip: 'Next time, compare two of the options and say which one is better.' };
  const good = "You said “It is good because it is cheap”. You can also say “That's a good point, but it is good because it is cheap.”";
  const compare = 'Compare two of the options and say which one is better.';
  // The learner's own "because" does not make it advice about reasons.
  assert.deepEqual(part3MoreIdeas(base, 'Give a reason every time you give an opinion: “I think … because …”.'), [good, compare]);
  assert.deepEqual(part3MoreIdeas(base, 'When you don’t agree, say so politely and give a reason: “That’s a good point, but …”.'), [compare]);
  assert.deepEqual(part3MoreIdeas(base, 'Compare two ideas directly in one sentence: “I think … is better than … because …”.'), [good]);
  assert.deepEqual(part3MoreIdeas({ ...base, phraseLine: '', decisionChecked: false }, 'Give a reason every time.'), ['Check the decision with your partner.', compare]);
  assert.deepEqual(part3MoreIdeas({ decisionChecked: false, phraseLine: 'Try next time: Use “So, shall we go with …?” when you suggest the final choice.' }), ['Use “So, shall we go with …?” when you suggest the final choice.']);
});

test('older saved feedback opens in the new layout, and the saved row is not changed', () => {
  const old = saved(['I think the group is good.', 'I agree with the group.'], { nextStep: 'Use each key phrase at least once.' });
  Object.assign(old.part3Feedback, {
    phraseLine: "You used: I think ×1; That's a good point, but ×0; So, shall we go with ×0 / Try next time: “It is good” → “That's a good point, but it is good.”",
    discourseTip: 'You mentioned 1 option (do it in person with a group); bring in another option such as do it online from home.', decisionChecked: true,
  });
  old.areas.discourse_management.improvement = old.part3Feedback.discourseTip;
  delete old.part3Feedback.keyPhrases;
  const before = structuredClone(old);
  const { first, more } = render(old);
  assert.deepEqual(old, before);
  assert.match(first, /One thing to try next time\nUse each key phrase at least once\./);
  assert.match(more, /You used: “I think”\./);
  assert.match(more, /More ideas for next time\nYou said “It is good”\. You can also say “That's a good point, but it is good\.”\nBring in another option such as do it online from home\.\n/);
  assert.doesNotMatch(more, /×|→|Try next time:|Tip:|You mentioned/);

  // The oldest rows have only the two interaction facts.
  const oldest = render({ ...old, part3Feedback: undefined });
  assert.match(oldest.first, /One thing to try next time\nUse each key phrase/);
  assert.match(oldest.more, /^Talking with your partner\n/);
  assert.doesNotMatch(oldest.more, /More ideas for next time|One thing to try next time/);
});

test('feedback with no saved main advice still shows one piece of advice, once', () => {
  // As before, the next saved advice is used, and it is not repeated below.
  const tipOnly = render(saved(['I think we can do it online from home.', 'So, shall we go with doing it in person with a group?'], { nextStep: '' }));
  assert.equal(times(tipOnly.html.toLowerCase(), 'say which option suits the goal best'), 1);
  assert.match(tipOnly.first, /One thing to try next time\nNext time, say which option suits the goal best/);
  const nothing = render({ transcript: 'Hello there.', improvedResponse: '', highlights: [], nextStep: '', interaction: { followUp: false, disagreement: false }, part3Feedback: { questionsAsked: 0, mentionedOptions: [], decisionChecked: true, keyPhrases: [], phraseLine: '', discourseTip: '', strength: '', nextStep: '', corrections: [] } });
  assert.ok(nothing.first.includes(DEFAULT_SPEAKING_TIP));
  assert.doesNotMatch(nothing.more, /More ideas for next time/);
});

test('Part 2 feedback keeps its advice inside More feedback', () => {
  const { first, more } = render({ ...A, part3Feedback: undefined, interaction: null, nextStep: 'Use although to join two ideas.' });
  assert.doesNotMatch(first, /One thing to try next time/);
  assert.match(more, /^One thing to try next time\nUse although to join two ideas\./);
  assert.doesNotMatch(more, /Talking with your partner|More ideas for next time/);
});

test('all 32 weeks: no idea says the main advice again and no phrase has an arrow', () => {
  for (let number = 1; number <= 32; number += 1) {
    const { options } = discussAndDecideForWeek({ number, ...weeks[number - 1] });
    for (const turns of [['Hello.'], [`I think ${options[0]} is good.`, 'I agree.'], [`I think ${options[0]} is better than ${options[1]}. What do you think?`, `So, shall we go with ${options[1]}?`]]) {
      const feedback = buildPart3Feedback({ conversation: talk(...turns), options });
      const ideas = part3MoreIdeas(feedback, feedback.nextStep);
      assert.equal(new Set(ideas).size, ideas.length);
      assert.doesNotMatch(ideas.join(' '), /→|Next time,|\bundefined\b/, `week ${number}`);
      if (!feedback.decisionChecked) assert.doesNotMatch(ideas.join(' '), /shall we go with|heck the decision/, `week ${number}`);
    }
  }
});
const { weeks } = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/two-stage-syllabus.json', 'utf8'));
