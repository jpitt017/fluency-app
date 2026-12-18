/** Deterministic guardrails shared by the spoken and typed Part 3 partners. */
import { decisionChoiceCount, optionPhrase } from './part3-option-phrase.mjs';

const ENGLISH_FUNCTION_WORDS = new Set([
  'a', 'about', 'after', 'all', 'also', 'am', 'an', 'and', 'are', 'as', 'at', 'be', 'because',
  'been', 'before', 'but', 'by', 'can', 'could', 'did', 'do', 'does', 'for', 'from', 'get', 'go',
  'had', 'has', 'have', 'he', 'her', 'here', 'him', 'his', 'how', 'i', 'if', 'in', 'is', 'it',
  'let', 'like', 'may', 'me', 'more', 'my', 'no', 'of', 'on', 'one', 'or', 'our', 'please',
  'should', 'so', 'that', 'the', 'their', 'them', 'then', 'there', 'they', 'think', 'this', 'to',
  'us', 'we', 'what', 'when', 'where', 'which', 'who', 'will', 'with', 'would', 'yes', 'you', 'your',
]);
const NON_ENGLISH_MARKERS = new Set([
  // Spanish and Catalan conversational words.
  'aqui', 'bona', 'bon', 'buen', 'buena', 'buenas', 'bueno', 'buenos', 'como', 'con', 'creo', 'de', 'del', 'des',
  'el', 'ella', 'en', 'es', 'esta', 'estamos', 'estoy', 'fue', 'gracias', 'hay', 'hace', 'hoy', 'la', 'las',
  'los', 'manana', 'mejor', 'mi', 'momento', 'muy', 'no', 'para', 'pero', 'pienso', 'por', 'porque', 'que',
  'quiero', 'si', 'somos', 'tambien', 'tengo', 'tiempo', 'una', 'vamos', 'vosotros', 'y', 'yo', 'junio',
  'cuando', 'donde', 'quien', 'cual', 'ahora', 'platja', 'gracies', 'amb', 'els', 'ens',
  // French, German and Italian guard words.
  'au', 'avec', 'bien', 'et', 'il', 'je', 'le', 'les', 'mais', 'qui', 'sont', 'une', 'vous',
  'das', 'der', 'die', 'guten', 'ich', 'nicht', 'und', 'wat', 'weil', 'allora', 'perche', 'sono', 'oggi', 'questa', 'questo',
]);
const NORMALISE = (value) => String(value ?? '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ARTICLES = new Set(['a', 'an', 'the', 'and', 'of', 'to', 'in', 'on']);

/** Conservative short-turn detection for Spanish and common European languages. */
export function isLikelyNonEnglishTurn(value) {
  const text = String(value ?? '').trim();
  if (!text) return false;
  if (/[^\p{Script=Latin}\p{M}\p{P}\p{N}\s]/u.test(text)) return true;
  const words = NORMALISE(text).split(/\s+/).filter(Boolean);
  if (words.length < 3) return false;
  const markers = words.filter((word) => NON_ENGLISH_MARKERS.has(word)).length;
  const english = words.filter((word) => ENGLISH_FUNCTION_WORDS.has(word)).length;
  return markers >= 2 && markers > english || (markers >= 1 && english === 0 && words.length >= 4);
}

function optionMatches(text, option) {
  const words = NORMALISE(option).split(' ').filter((word) => word.length > 2 && !ARTICLES.has(word));
  if (!words.length) return false;
  const source = ` ${NORMALISE(text)} `;
  return words.every((word) => source.includes(` ${word} `));
}

/**
 * Final deterministic summary when the learner explicitly agrees on the option(s).
 * For a two-choice goal, only two options actually named in the agreement turn
 * are summarised; an earlier partner suggestion can never become a choice.
 */
export function agreementReply({ transcript, messages = [], options = [], decisionTask = '' } = {}) {
  const learner = String(transcript ?? '').trim();
  // Agreement words are looked for outside the option names: Week 5's "the
  // cheapest phone that works well" is not the learner saying "that works".
  const withoutOptions = (Array.isArray(options) ? options : []).reduce(
    (text, option) => text.replace(new RegExp(String(option).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' '),
    learner,
  );
  // Hotfix 41c: "We decided to go for the historic town" states the decision too.
  if (!/\b(?:let'?s agree|agree on|we agree|i agree|yeah|yes|that works|sounds good|our top two|the two most important|let'?s (?:choose|pick|go with)|we(?:'ve| have)? (?:decided|chosen|chose))\b/i.test(withoutOptions)) return null;
  const selected = (Array.isArray(options) ? options : []).filter((option) => optionMatches(learner, option));
  const required = decisionChoiceCount(decisionTask);
  // E2: if the goal needs two but the learner settled on only one, nudge once.
  if (required === 2 && selected.length === 1) {
    const historyText = [...(Array.isArray(messages) ? messages : []).map((message) => message?.content), learner].filter(Boolean).join(' ');
    const other = (Array.isArray(options) ? options : []).find((option) => !selected.includes(option) && optionMatches(historyText, option))
      || (Array.isArray(options) ? options : []).find((option) => !selected.includes(option));
    const first = optionPhrase(selected[0]);
    const second = other ? optionPhrase(other) : 'another option';
    return `Let's keep ${first}, and we can choose one more. Shall we also choose ${second}?`;
  }
  if (selected.length !== required) return null;
  const history = [...(Array.isArray(messages) ? messages : []).map((message) => message?.content), learner]
    .filter(Boolean).join(' ');
  const timing = history.match(/\b(?:at\s+)?the\s+end\s+of\s+(January|February|March|April|May|June|July|August|September|October|November|December)\b/i);
  return agreedSentence(selected, timing ? `, at the end of ${timing[1]}` : '');
}

export function recastPartnerReply({ transcript, options = [] } = {}) {
  const text = String(transcript ?? '').trim();
  const lower = NORMALISE(text);
  if (/\bbut thats the case\b/i.test(lower)) return "Sorry, do you mean that's fine?";
  if (/\bjunio\b/i.test(lower)) return 'In English: June. That sounds like a good time.';
  if (/\bin end of june\b/i.test(lower)) return 'At the end of June — good idea. Which week suits everyone?';
  const foodContext = (Array.isArray(options) ? options : []).some((option) => /food budget/i.test(String(option)));
  if (foodContext && /\bone shot every week\b/i.test(lower)) return 'One shop a week — good idea. Would that work for everyone?';
  return null;
}

/**
 * Task 42 · 21: the closing turn is a full, friendly sentence that names
 * the agreed choice(s): "Great, we've agreed on two: the cleaning rota and
 * quiet hours. Tap “Finish and get feedback” when you're ready."
 */
export function agreedSentence(choices, extra = '') {
  const named = (Array.isArray(choices) ? choices : []).map((option) => optionPhrase(option));
  if (!named.length) return '';
  const summary = named.length === 2 ? `two: ${named[0]} and ${named[1]}` : named.join(' and ');
  return `Great, we've agreed on ${summary}${extra}. Tap “Finish and get feedback” when you're ready.`;
}

/** The agreement turn, in the current wording or the saved "So we've agreed:" form. */
export const AGREEMENT_SUMMARY = /^(?:so we'?ve agreed:|(?:great, )?we'?ve agreed on\b)/i;

export function isAgreementSummary(value) {
  return AGREEMENT_SUMMARY.test(String(value ?? '').trim().replace(/[’]/g, "'"));
}
