/**
 * Explicit learner-side alternatives and nearly-right guidance for Weeks 1–4
 * grammar questions. No stemming, model calls, or general fuzzy matching is used.
 */
import { answersEquivalent } from '../b1b2/contractions.mjs';
import { markFixedGrammarAnswer, matchesGrammarAnswer } from './grammar-marking.mjs';
import { bareFixMatches, fixAnswerEquivalent } from './fix-feedback.mjs';

export const LEARNER_GRAMMAR_ALTERNATIVES = Object.freeze({
  'W1-F3': ['I knew her for years before we worked together.'],
  // Task 49 (1.28): W1-E2 is gone; W1-V3 lists never saw in its own accepted list.
});

export const NEARLY_RIGHT_GRAMMAR_ANSWERS = Object.freeze({
  // The interrupted-action pattern: past simple is the event, not the
  // target. Name the form the learner wrote.
  'W1-G1': [
    {
      match: ['drove'],
      feedback: 'drove is the past simple. Use the past continuous for the longer action that was happening when something else happened: were driving.',
    },
  ],
  // The earlier-action pattern: past simple puts the two actions in the wrong
  // order. Name the form the learner wrote.
  // Task 49 (7.31): the train item is now W1-C7, "had ... left / has ... left";
  // its whyNot explains the wrong option, so there is no Nearly answer.
  // The life-experience pattern: past simple needs a finished time. Name the
  // form the learner wrote.
  'W1-C5': [
    {
      match: ['Did ... live'],
      feedback: '"Did ... live" is the past simple. "Ever" asks about experience up to now, so use the present perfect: Have you ever lived.',
    },
  ],
  'W2-G5': [
    {
      match: ['am going to help', "I'm going to help"],
      feedback: 'Going to describes a plan made before. For a quick offer now, use will help.',
    },
  ],
  'W3-V2': [
    {
      match: ['was closed', 'By the time we got there, the shop was closed.'],
      feedback: 'was closed is the past passive. Use the past perfect for the earlier action, the thing that was already finished before we got there: had closed.',
    },
  ],
});

export function nearlyRightGrammarFeedback(item, answer) {
  if (!item || !Object.hasOwn(NEARLY_RIGHT_GRAMMAR_ANSWERS, item.id)) return null;
  const text = Array.isArray(answer) ? answer.join(' ... ') : String(answer ?? '');
  if (!text.trim()) return null;
  for (const rule of NEARLY_RIGHT_GRAMMAR_ANSWERS[item.id]) {
    if (rule.match.some((candidate) => answersEquivalent(candidate, text))) {
      return rule.feedback;
    }
  }
  return null;
}

export function markLearnerGrammarAnswer(item, answer) {
  // Nearly-right answers (such as W3-V2 "was closed") are marked false with kind
  // guidance rather than rejected as invalid input.
  if (nearlyRightGrammarFeedback(item, answer)) return false;
  // Validate the form and options with the normal server-side marker first.
  if (markFixedGrammarAnswer(item, answer)) return true;
  if (item.step === 'Fix' && typeof item.key === 'string') {
    const text = Array.isArray(answer) ? answer.join(' ... ') : answer;
    if (fixAnswerEquivalent(text, item.key) || bareFixMatches(item.prompt, item.key, text)) return true;
  }
  const alternatives = Object.hasOwn(LEARNER_GRAMMAR_ALTERNATIVES, item.id)
    ? LEARNER_GRAMMAR_ALTERNATIVES[item.id]
    : [];
  const text = Array.isArray(answer) ? answer.join(' ... ') : answer;
  return alternatives.some((candidate) => matchesGrammarAnswer(candidate, text, item.step === 'Fix'));
}
