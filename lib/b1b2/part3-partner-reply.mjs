/**
 * One Part 3 partner turn, shared by the recorded turn route, the typed chat
 * route and the real-model eval, so all three give the learner exactly the
 * same partner (task 41 · items 2–3).
 *
 * The model (120B, 20B fallback) is the normal path. Its reply is repaired and
 * trimmed rather than thrown away: a third sentence is cut, an over-long
 * sentence is split, an invented option form is mended. Only a reply that is
 * still unusable is retried once with the reason; the deterministic fallback is
 * the last resort. Every turn reports where its reply came from, so the
 * model-vs-fallback rate can be logged and measured.
 *
 * Sources:
 *   model        – the model's reply, possibly trimmed or repaired
 *   model-retry  – the model's reply to the one retry
 *   fallback     – the deterministic reply (helpfulPart3Fallback)
 *   rule         – an intended deterministic turn: agreement summary,
 *                  language recast, decision change, finish summary
 */
import { safeChatReply, sentencesWithinLimit } from './chat-language.mjs';
import {
  asksForNewIdeas, helpfulPart3Fallback, isGenericPart3Fallback, learnerExcludedOptions,
  optionMentioned, optionReferenced, part3RetryInstruction, proposedOptions, repeatsEarlierReply,
} from './part3-feedback.mjs';
import { agreedSentence, agreementReply, isAgreementSummary, recastPartnerReply } from './part3-partner-behaviour.mjs';
import {
  FINISH_PROMPT, agreedOptions, decisionChangeReply, proposalCount, partnerTurnNumber, regulatePartnerReply, splitSentences,
} from './part3-partner-guard.mjs';
import { decisionChoiceCount, optionPhrase, repairInventedOptionForms } from './part3-option-phrase.mjs';

export const PART3_REPLY_SOURCES = Object.freeze(['model', 'model-retry', 'fallback', 'rule']);

/** A reply that says a decision has already been made. */
const CLAIMS_DECISION = /\b(?:earlier we (?:chose|agreed|decided)|we(?:'ve| have) (?:already )?(?:agreed|chosen|decided)|as we (?:agreed|decided))\b/i;
const ASKING_TO_FINISH = /\b(?:let'?s finish|let'?s stop|i'?m done|i'?m finished|that'?s (?:it|all|everything)|can we finish|shall we finish|finish here|we'?re done|time'?s up)\b/i;
const MAX_WORDS = 20;
const wordCount = (sentence) => (String(sentence).match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;

function capitalise(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** Split one over-long sentence at a clause boundary into two full sentences. */
function splitLongSentence(sentence) {
  const end = /[.!?]$/.test(sentence) ? sentence.slice(-1) : '.';
  const body = sentence.replace(/[.!?]+$/, '');
  for (const boundary of [/;\s+/, /,\s+(?=but\b)/i, /,\s+(?=so\b)/i, /,\s+(?=and\b)/i, /\s+[—–-]\s+/, /,\s+(?=which\b)/i]) {
    const match = boundary.exec(body);
    if (!match) continue;
    const first = body.slice(0, match.index).trim();
    const second = body.slice(match.index + match[0].length).trim()
      .replace(/^(?:and|so)\s+/i, '');
    if (wordCount(first) >= 3 && wordCount(second) >= 3) return [`${first}.`, `${capitalise(second)}${end}`];
  }
  return [sentence];
}

/**
 * Fit a reply to the partner's limits without discarding it: at most two
 * sentences, and for Weeks 1–8 no sentence over 20 words. A question is kept
 * in preference to a second statement, so the turn still hands back.
 *
 * @returns {string} '' when nothing usable is left
 */
export function fitPartnerReply(text, week, { keepQuestion = true } = {}) {
  let sentences = splitSentences(String(text ?? '').replace(/\s*\n+\s*/g, ' ').trim());
  if (week <= 8) {
    sentences = sentences.flatMap((sentence) => (wordCount(sentence) > MAX_WORDS ? splitLongSentence(sentence) : [sentence]))
      .filter((sentence) => wordCount(sentence) <= MAX_WORDS);
  }
  sentences = sentences.filter((sentence) => wordCount(sentence) >= 1);
  // A bare interjection ("Sure!", "Good idea.") is not worth one of the two sentences.
  if (sentences.length > 2) sentences = sentences.filter((sentence, index) => index > 0 || wordCount(sentence) > 2 || /\?$/.test(sentence));
  if (!sentences.length) return '';
  if (sentences.length <= 2) return sentences.join(' ');
  // "What about the mountain walk? It would be good exercise. …": a leading
  // question carries the suggestion, so it stays with its reason.
  if (keepQuestion && /\?$/.test(sentences[0])) return sentences.slice(0, 2).join(' ');
  const firstStatement = sentences.find((sentence) => !/\?$/.test(sentence)) ?? sentences[0];
  const question = keepQuestion ? sentences.find((sentence, index) => /\?$/.test(sentence) && index > sentences.indexOf(firstStatement)) : null;
  return (question ? [firstStatement, question] : sentences.slice(0, 2)).join(' ');
}

function withinLimits(reply, week) {
  const count = splitSentences(reply).length;
  return count >= 1 && count <= 2 && (week > 8 || sentencesWithinLimit(reply, MAX_WORDS));
}

/** The finish summary when the learner asks to stop (task 34c · D6). */
function finishSummary({ messages, learnerTurn, options }) {
  // A decision the learner proposed and the partner closed is the summary.
  const agreed = agreedOptions({ messages, options, includeLearnerProposals: true });
  if (agreed.length) return agreedSentence(agreed);
  const conversation = [...messages.map((message) => String(message?.content ?? '')), String(learnerTurn ?? '')].join(' ');
  const counts = options.map((option) => [option, conversation.toLowerCase().split(String(option).toLowerCase()).length - 1])
    .filter(([, hits]) => hits > 0)
    .sort((a, b) => b[1] - a[1]);
  const picked = counts[0]?.[0];
  return `${picked ? `We've talked through the options, and ${optionPhrase(picked)} came up most.` : 'We have compared the main options.'} ${FINISH_PROMPT}`;
}

/** Per-turn facts appended to the reviewed system prompt (the prompt itself is unchanged). */
export function part3TurnContext({ messages = [], learnerTurn = '', options = [], decisionTask = '' } = {}) {
  const all = options.filter(Boolean);
  if (!all.length) return '';
  const everything = [...messages.map((message) => String(message?.content ?? '')), learnerTurn].join(' ');
  const discussed = all.filter((option) => optionMentioned(everything, option));
  const fresh = all.filter((option) => !discussed.includes(option));
  const excluded = learnerExcludedOptions({ history: messages, learnerTurn, options: all });
  const turn = partnerTurnNumber(messages);
  const lines = [`This turn (partner turn ${turn}):`];
  lines.push(`- Already discussed: ${discussed.map(optionPhrase).join(', ') || 'none yet'}. Not yet discussed: ${fresh.map(optionPhrase).join(', ') || 'none'}.`);
  lines.push('- Name options exactly as written here (for example “the museum”, “the mountain walk”). Never add “-ing” to an option name.');
  if (excluded.length) lines.push(`- The learner said they have already discussed ${excluded.map(optionPhrase).join(' and ')}. Do not suggest ${excluded.length === 1 ? 'it' : 'them'} again.`);
  if (asksForNewIdeas(learnerTurn)) lines.push(`- The learner asked you for ideas: suggest ${fresh.filter((option) => !excluded.includes(option)).map(optionPhrase)[0] ?? 'comparing the two options you both like most'}, which nobody has mentioned yet, with one reason. Do not only agree.`);
  else if (shouldChallenge({ messages, learnerTurn, options: all })) lines.push('- This turn, before you agree, gently disagree with one reason (“That\'s a good point, but …”) or ask “Why do you think so?”, so the learner explains more.');
  if (/\?/.test(learnerTurn)) lines.push("- The learner asked a question: your first sentence answers it.");
  const proposed = proposedOptions(learnerTurn, all);
  const needsTwo = decisionChoiceCount(decisionTask) === 2;
  if (proposed.length && !(needsTwo && proposed.length === 1)) {
    lines.push(`- The learner proposed the decision: ${proposed.map(optionPhrase).join(' and ')}. In ONE sentence, agree with a reason, or politely disagree with a reason and still accept their choice. Do not ask a question and do not suggest another option.`);
  } else if (proposed.length) {
    lines.push(`- The learner proposed ${optionPhrase(proposed[0])}, but the goal needs two: agree and suggest which second option to add.`);
  } else if (turn >= 6 && proposalCount(messages) === 0) {
    lines.push('- It is time to propose a decision: “So, shall we go with …?”');
  }
  lines.push('- Never repeat a sentence you have already said in this conversation.');
  return lines.join('\n');
}

const SUGGESTS = /\b(?:shall we (?:go with|choose|pick)|let'?s (?:go with|choose|pick)|how about|what about|why don'?t we|we could (?:go with|choose|pick|try)|i(?:'d| would) (?:suggest|go with|choose|pick)|my (?:choice|vote) (?:is|would be))\b/i;
const ATTRIBUTES = /\b(?:you (?:said|mentioned|suggested|chose|picked|prefer(?:red)?|like(?:d)?|wanted|think|thought)|your (?:idea|suggestion|choice|point)|as you said|like you said)\b/i;

/**
 * Task 42 · 16/20: in one sentence that suggests or proposes, the partner
 * names no more options than the goal asks for (one for "agree on the best",
 * two for "the two most important").
 */
export function proposesTooManyOptions(reply, { options = [], decisionTask = '' } = {}) {
  const limit = decisionChoiceCount(decisionTask);
  return splitSentences(String(reply ?? '')).some((sentence) => SUGGESTS.test(sentence)
    && options.filter((option) => optionMentioned(sentence, option)).length > limit);
}

/**
 * Task 42 · 17: the partner only reports what the learner really said. A
 * sentence that says "you said / your idea" names only options the learner
 * has named.
 */
export function misattributesToLearner(reply, { learnerTurn = '', messages = [], options = [] } = {}) {
  const learnerWords = [...(Array.isArray(messages) ? messages : []).filter((message) => message?.role === 'user').map((message) => String(message.content ?? '')), String(learnerTurn ?? '')].join(' ');
  // A question ("What do you think about the museum?") claims nothing.
  return splitSentences(String(reply ?? '')).some((sentence) => !/\?\s*$/.test(sentence) && ATTRIBUTES.test(sentence)
    && options.some((option) => optionMentioned(sentence, option) && !optionMentioned(learnerWords, option)));
}

/** A partner sentence that pushes back or asks the learner to explain. */
const CHALLENGE = /\b(?:that'?s a (?:good|fair) point,? but|i'?m not (?:so )?sure|i see (?:your point|what you mean),? but|i don'?t (?:really )?agree|on the other hand|why do you think|why\?)/i;

/**
 * Once or twice per discussion the partner gently disagrees or asks "Why?"
 * before agreeing, so the learner has to explain (hotfix 41c · 7). Only on
 * a learner statement that gives an opinion, never on a question, an idea
 * request or a proposed decision, and never twice in a row.
 */
export function shouldChallenge({ messages = [], learnerTurn = '', options = [] } = {}) {
  const partnerReplies = (Array.isArray(messages) ? messages : []).filter((message) => message?.role === 'assistant').map((message) => String(message.content ?? ''));
  const challenges = partnerReplies.filter((reply) => CHALLENGE.test(reply)).length;
  if (challenges >= 2) return false;
  if (partnerReplies.length && CHALLENGE.test(partnerReplies.at(-1))) return false;
  const turn = String(learnerTurn ?? '');
  if (asksForNewIdeas(turn) || proposedOptions(turn, options).length) return false;
  if (!options.some((option) => optionMentioned(turn, option))) return false;
  // The second partner turn is the first natural moment; a second challenge
  // waits until at least two turns later.
  const number = partnerReplies.length + 1;
  return challenges === 0 ? number >= 2 : number >= 4;
}

/** Generic closing questions that may be swapped for variety; content questions are kept. */
const TAG_QUESTION = /^(?:what do you think(?: about (?:that|it|this))?|do you agree|how about you|what about you|what's your view|which one do you prefer|would that work for everyone|which one do you think is best for us|which option are you leaning towards|what would you choose)\?$/i;
const VARIED_ENDINGS = ['Do you agree?', 'How about you?', 'Which one do you prefer?', 'Would that work for everyone?', "What's your view?", 'What do you think?'];
const normaliseQuestion = (value) => String(value ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();

/**
 * The last word on every partner turn (hotfix 41c · 8):
 *   - after the decision is agreed there is no question, and the finish
 *     prompt is never said twice in a row: a short "Great!" is enough;
 *   - a generic closing question ("What do you think?") is not repeated from
 *     the last two partner turns; another short B1 question is used instead.
 */
export function finalisePartnerReply({ reply, messages = [], options = [] } = {}) {
  let text = String(reply ?? '').trim();
  if (!text) return text;
  const history = Array.isArray(messages) ? messages : [];
  const partnerReplies = history.filter((message) => message?.role === 'assistant').map((message) => String(message.content ?? ''));
  const lastPartner = partnerReplies.at(-1) ?? '';
  const finishSaid = /finish and get feedback/i.test(lastPartner);
  const decided = finishSaid || agreedOptions({ messages: history, options, includeLearnerProposals: true }).length > 0;
  const statesDecision = /\b(?:we(?:'ve| have)? (?:agreed|decided|chosen)|so we'?ll (?:go|change)|let'?s go with)\b/i.test(text) || /finish and get feedback/i.test(text);
  if (decided && finishSaid && (/finish and get feedback/i.test(text) || isAgreementSummary(text)) && !/^(?:earlier we chose|so we'?ll change to)/i.test(text)) {
    // The agreement summary is kept (the page uses it to mark the decision),
    // without a second finish prompt.
    const summary = /^((?:so we'?ve agreed:|(?:great, )?we'?ve agreed on\b)[^.]*\.)/i.exec(text)?.[1];
    if (summary && /^great\b/i.test(summary)) return summary;
    return summary ? `${summary} Great!` : 'Great!';
  }
  if (decided || statesDecision) {
    // No question once the decision is made.
    const statements = splitSentences(text).filter((sentence) => !/\?$/.test(sentence));
    if (!statements.length) return /^(?:earlier we chose|so you'?d prefer|earlier we talked)/i.test(text) ? text : 'Great!';
    if (!/^(?:earlier we chose|so you'?d prefer|earlier we talked)/i.test(text)) text = statements.join(' ');
    return text;
  }
  const sentences = splitSentences(text);
  const last = sentences.at(-1) ?? '';
  if (sentences.length && TAG_QUESTION.test(last)) {
    const recent = partnerReplies.slice(-2).flatMap((earlier) => splitSentences(earlier).filter((sentence) => /\?$/.test(sentence)).map(normaliseQuestion));
    if (recent.includes(normaliseQuestion(last))) {
      const pick = VARIED_ENDINGS.find((ending) => !recent.includes(normaliseQuestion(ending)) && normaliseQuestion(ending) !== normaliseQuestion(last));
      if (pick) text = [...sentences.slice(0, -1), pick].join(' ');
    }
  }
  return text;
}

const RETRY_REASONS = {
  'no-idea': null,
  empty: 'Your previous reply could not be used. Answer the learner’s actual point in your own words with one real reason.',
  generic: null,
  repeat: 'Your previous reply repeated something you already said. Say something new.',
  resuggested: null,
  'agreement-summary': 'The learner has not agreed on a decision yet. Do not summarise an agreement; keep discussing.',
  'false-decision': 'Nothing has been agreed yet. Do not say “Earlier we chose” or that a decision was made; answer the learner’s point with one real reason.',
  'too-long': `Your previous reply was too long. Use at most two short sentences of no more than ${MAX_WORDS} words each.`,
  'invented-form': 'Name every option as a noun phrase (“the museum”), never with “-ing” added.',
  'too-many-options': null,
  misattributed: 'Your previous reply said the learner mentioned something they did not say. Only refer to what the learner actually said; give your own idea as your own.',
  proposal: 'The learner proposed a decision. In one sentence, agree with a real reason, or politely disagree with a reason and still accept it. Do not ask a question and do not suggest another option.',
};

/**
 * Compose one partner turn.
 *
 * @param {object} input
 * @param {(systemContent: string, history: Array<{role: string, content: string}>) => Promise<{ text: string, fallbackUsed?: boolean }>} input.complete
 *   One model call (120B, falling back to 20B inside) with the given system
 *   prompt and the earlier turns (with any invented option form repaired); the
 *   caller appends the learner's newest turn.
 * @param {string} input.systemPrompt  the reviewed partner prompt
 * @param {string} input.learnerTurn   the learner's newest turn
 * @param {Array<{role: string, content: string}>} [input.messages] earlier turns
 * @param {string[]} [input.options]
 * @param {string} [input.decisionTask]
 * @param {string} [input.scenario]
 * @param {number} input.week
 * @param {boolean} [input.countsAsEnglish]
 * @returns {Promise<{ reply: string, source: 'model'|'model-retry'|'fallback'|'rule', modelCalls: number, partnerFallbackUsed: boolean, rejected: string[] }>}
 */
export async function composePart3PartnerReply({
  complete, systemPrompt, learnerTurn, messages = [], options = [], decisionTask = '', scenario = '', week, countsAsEnglish = true,
}) {
  const all = (Array.isArray(options) ? options : []).filter(Boolean);
  const history = (Array.isArray(messages) ? messages : []).map((message) => (message?.role === 'assistant'
    ? { ...message, content: repairInventedOptionForms(message.content, all) }
    : { ...message, content: String(message?.content ?? '').replace(/[’‘]/g, "'") }));
  // Curly apostrophes (“let’s”) must match the same rules as straight ones.
  const turn = String(learnerTurn ?? '').replace(/[’‘]/g, "'");
  const result = { modelCalls: 0, partnerFallbackUsed: false, rejected: [] };
  const context = { learnerTurn: turn, history, options: all, helpfulFallback: (input) => helpfulPart3Fallback({ ...input, decisionTask, maxWords: week <= 8 ? MAX_WORDS : Infinity }) };
  const fallback = () => helpfulPart3Fallback({ learnerTurn: turn, options: all, history, decisionTask, maxWords: week <= 8 ? MAX_WORDS : Infinity });

  const call = async (system) => {
    result.modelCalls += 1;
    const answer = await complete(system, history);
    result.partnerFallbackUsed ||= Boolean(answer?.fallbackUsed);
    return String(answer?.text ?? '');
  };

  // Without a discussion task there is nothing to regulate: the old path.
  if (!all.length) {
    const text = await call(systemPrompt);
    const reply = safeChatReply(text, week, context);
    return { ...result, reply, source: reply === text.trim() ? 'model' : 'fallback' };
  }

  // Intended deterministic turns need no model call.
  const rule = agreementReply({ transcript: turn, messages: history, options: all, decisionTask })
    || (countsAsEnglish ? recastPartnerReply({ transcript: turn, options: all }) : null)
    || decisionChangeReply({ transcript: turn, messages: history, options: all })
    || (ASKING_TO_FINISH.test(turn) ? finishSummary({ messages: history, learnerTurn: turn, options: all }) : null);
  if (rule) return { ...result, reply: finalisePartnerReply({ reply: rule, messages: history, options: all }), source: 'rule' };

  const proposed = proposedOptions(turn, all);
  const needsTwo = decisionChoiceCount(decisionTask) === 2;
  const closing = proposed.length && !(needsTwo && proposed.length === 1) ? 'finish' : 'question';
  const excluded = learnerExcludedOptions({ history, learnerTurn: turn, options: all });
  const turnContext = part3TurnContext({ messages: history, learnerTurn: turn, options: all, decisionTask });
  const freshIdeas = all.filter((option) => !excluded.includes(option) && !optionMentioned([...history.map((m) => m.content), turn].join(' '), option));
  const baseSystem = `${systemPrompt}\n\n${turnContext}`;

  /**
   * For a proposed decision, the one statement that answers it: it names the
   * proposed option (or no other option) and is long enough to carry a reason.
   */
  const proposalAnswer = (text) => {
    const statements = splitSentences(text).filter((sentence) => !/\?$/.test(sentence));
    const others = all.filter((option) => !proposed.includes(option));
    const naming = statements.find((sentence) => proposed.some((option) => optionReferenced(sentence, option, all)) && wordCount(sentence) >= 5);
    const neutral = statements.find((sentence) => wordCount(sentence) >= 6 && !others.some((option) => optionMentioned(sentence, option)));
    return naming ?? neutral ?? '';
  };

  /** The model's text made usable, or a reason it cannot be. */
  const review = (raw) => {
    let text = repairInventedOptionForms(String(raw ?? '').trim(), all);
    if (!text) return { reason: 'empty' };
    if (closing === 'finish') {
      text = proposalAnswer(text);
      if (!text) return { reason: 'proposal' };
    }
    if (!agreementReply({ transcript: turn, messages: history, options: all, decisionTask }) && isAgreementSummary(text)) return { reason: 'agreement-summary' };
    // "Earlier we chose …" only after a decision was really agreed (task 41).
    if (CLAIMS_DECISION.test(text) && !agreedOptions({ messages: history, options: all, includeLearnerProposals: true }).length) return { reason: 'false-decision' };
    text = fitPartnerReply(text, week, { keepQuestion: closing !== 'finish' });
    if (!text) return { reason: 'too-long' };
    text = regulatePartnerReply({ reply: text, messages: history, learnerTurn: turn, options: all, scenario, allowFallback: false, closing });
    if (!text) return { reason: 'empty' };
    text = closing === 'finish' ? text : fitPartnerReply(text, week);
    if (!text || !withinLimits(text, week)) return { reason: 'too-long' };
    if (isGenericPart3Fallback(text)) return { reason: 'generic' };
    if (repeatsEarlierReply(text, history)) return { reason: 'repeat' };
    if (proposesTooManyOptions(text, { options: all, decisionTask })) return { reason: 'too-many-options' };
    if (misattributesToLearner(text, { learnerTurn: turn, messages: history, options: all })) return { reason: 'misattributed' };
    // The learner names an excluded option only to say it was discussed, so
    // only their own proposal of it lets the partner name it again.
    const resuggested = excluded.filter((option) => optionMentioned(text, option) && !proposed.includes(option));
    if (resuggested.length) return { reason: 'resuggested', resuggested };
    // Hotfix 41c · 7: asked for ideas, the partner names an option nobody has
    // mentioned yet, not just agreement.
    if (closing === 'question' && asksForNewIdeas(turn) && freshIdeas.length && !freshIdeas.some((option) => optionMentioned(text, option))) return { reason: 'no-idea' };
    return { text };
  };

  const first = review(await call(baseSystem));
  if (first.text) return { ...result, reply: finalisePartnerReply({ reply: first.text, messages: history, options: all }), source: 'model' };
  result.rejected.push(first.reason);

  const fresh = all.filter((option) => !excluded.includes(option) && !optionMentioned([...history.map((m) => m.content), turn].join(' '), option));
  const instruction = first.reason === 'no-idea'
    ? `The learner asked you for ideas. Suggest ${optionPhrase(freshIdeas[0])}, which nobody has mentioned yet, with one short reason, then ask what they think.`
    : first.reason === 'too-many-options'
    ? (decisionChoiceCount(decisionTask) === 2
      ? 'The goal is to choose two options. Suggest or propose at most two options at once.'
      : 'The goal is to choose ONE option. Suggest or propose only one option, with one reason, then ask what they think.')
    : first.reason === 'generic'
    ? part3RetryInstruction({ learnerTurn: turn, options: all.filter((option) => !excluded.includes(option)), history })
    : first.reason === 'resuggested'
      ? `The learner has already discussed ${first.resuggested.map(optionPhrase).join(' and ')}. Do not suggest ${first.resuggested.length === 1 ? 'it' : 'them'} again${fresh.length ? `; suggest ${optionPhrase(fresh[0])} instead` : ''}.`
      : RETRY_REASONS[first.reason];
  const second = review(await call(`${baseSystem}\n\n${instruction}`));
  if (second.text) return { ...result, reply: finalisePartnerReply({ reply: second.text, messages: history, options: all }), source: 'model-retry' };
  result.rejected.push(second.reason);

  // Last resort: deterministic, built within the same limits.
  return { ...result, reply: finalisePartnerReply({ reply: fallback(), messages: history, options: all }), source: 'fallback' };
}

/**
 * The log label for a partner turn, appended to the logged model so the
 * model-vs-fallback rate can be read from `ai_request_logs` with a SELECT:
 * e.g. `openai/gpt-oss-120b;reply=model`. No learner text is ever logged.
 */
export function partnerReplyLogLabel(model, source) {
  return PART3_REPLY_SOURCES.includes(source) ? `${model};reply=${source}` : model;
}
