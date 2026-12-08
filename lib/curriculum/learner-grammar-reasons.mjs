/**
 * A few teacher-authored explanations use grammar terms that are harder for B1
 * learners. Keep the teacher bank unchanged and use these explicit learner
 * versions after checking an answer (and when restoring that answer).
 */
export const LEARNER_GRAMMAR_REASONS = Object.freeze({
  'W1-C3': 'Both answers can work. Had left means the train left before you arrived.',
  'W1-C5': 'Both questions can work. Have you ever lived asks about life up to now.',
  'W1-G1': 'Both answers work. Were driving shows what was happening when it rained.',
  'W1-F3': "Know is a state verb, so we don't say 'was knowing'. To show something started before another past action, use had + past participle: I had known her for years before we worked together. You can also say I knew her for years — the meaning is almost the same.",
  'W1-E2': 'Both answers work. Had never seen shows the earlier time.',
  'W2-R2': 'Use will in the main part of the sentence, and the present simple after as soon as.',
  'W3-L1': 'In questions, do comes before the person: What time do you get home?',
  'W4-L1': 'Use where for a place when a full sentence follows: the restaurant where we had our first date.',
});

/** Return the learner's explanation without changing the teacher's copy. */
export function learnerGrammarReason(item) {
  if (!item) return null;
  return Object.hasOwn(LEARNER_GRAMMAR_REASONS, item.id) ? LEARNER_GRAMMAR_REASONS[item.id] : item.reason ?? null;
}

const LEARNER_FORM_NAMES = Object.freeze({
  'past-simple-finished': 'the past simple',
  'past-perfect': 'the past perfect',
  'used-to-would': 'used to or would for a past habit',
  'present-simple-habit': 'the present simple for a habit',
  'articles-a-an': 'a or an before a job or thing',
  'past-continuous': 'the past continuous',
  'present-perfect-experience': 'the present perfect',
  'present-perfect-continuous': 'the present perfect continuous with since',
  'present-continuous-arrangement': 'the present continuous for an arrangement',
  'time-clauses-present-simple': 'the present simple after a time word',
  'going-to-plan-prediction': 'going to for a plan',
  'will-offer-opinion': 'will for an offer or opinion',
  'present-simple-timetable': 'the present simple for a timetable',
  'conditionals-0-2': 'a conditional sentence',
  'obligation-have-to-must': 'have to or must for an obligation',
  'no-obligation-dont-have-to': 'don’t have to when something is not necessary',
  'advice-should': 'should for advice',
  'prohibition-mustnt': 'mustn’t for something that is not allowed',
  'question-word-order': 'the correct word order in a question',
  'contrast-linkers': 'a linking word to show a contrast',
  'relative-clauses': 'a relative clause to describe a place or person',
  'comparatives': 'a comparative to compare two things',
  'past-simple-passive': 'the past passive',
  'present-simple-passive': 'the present passive',
  'ability-can-could': 'can or could for ability',
  'permission-can-could': 'can or could to ask permission',
});

/** Short learner-facing praise based on the item's target form and the answer. */
export function learnerGrammarPraise(item, answer) {
  const reason = learnerGrammarReason(item);
  if (!reason) return null;
  const form = LEARNER_FORM_NAMES[item.rule];
  const text = String(Array.isArray(answer) ? answer.join(' ... ') : answer ?? '').trim();
  const cleanReason = reason.replace(/;+/g, ',').replace(/\.{2,}/g, '.').trim();
  const praise = form && text
    ? `You used ${form}: ${text} — ${cleanReason}`
    : cleanReason;
  return praise.replace(/;+/g, ',').replace(/\.{2,}/g, '.').replace(/ — ([A-Z])/, (_all, first) => ` — ${first.toLowerCase()}`);
}
