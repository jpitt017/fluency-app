/**
 * Shared, client-safe helpers for the speaking plan card, the Part 3 report
 * turn and the pre-feedback self-check (task 20). Pure data and formatting
 * only — no I/O — so the components and the unit tests read the same source
 * of truth.
 *
 * Everything here is week-agnostic on purpose: the same card, report prompt
 * and self-check run for every week the syllabus opens (1–32), not only the
 * four pilot weeks with authored speaking support.
 */
import { knownOptionPhrase } from './part3-option-phrase.mjs';
import { talkLength } from './talk-length.mjs';

/**
 * Shared wording for the weekly speaking task (task 20's wording rules).
 * These lines are fixed copy: every week says the same thing. Only the talk
 * length changes with the week (`talk-length.mjs`).
 */
// Part 2 header (Grammar Plan, 22 Dec 2026): "Your talk", never "Long turn".
export const PART2_HEADER = (week) => `Part 2 · Your talk · ${talkLength(week).text} · Counts for Week ${week}`;
/** The heading of the recording step. */
export const PART2_RECORD_HEADER = (week) => `2. Record · ${talkLength(week).text}`;
/** The one plan instruction (1–2 key words per point, 5–8 in total). */
export const PART2_PLAN_COPY = 'Plan (1 minute). Write 1–2 key words for each point, not sentences.';

/** Task 49 (1.16): the optional 1-minute Part 2 planning timer. */
export const PART2_PLAN_SECONDS = 60;
export const PART2_PLAN_TIMER_START = 'Start 1-minute timer';
export const PART2_PLAN_TIMER_DONE = "Time's up. Now record your talk.";

/** "1:00", "0:09": minutes and two-digit seconds, never negative. */
export function formatPlanTime(seconds) {
  const left = Math.max(0, Math.ceil(Number(seconds) || 0));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
/** Shown once a first recording exists. */
export const PART2_LISTEN_COPY =
  'Listen to yourself, then read your feedback. Did you talk about every point? Then record again.';
/** The record step: try 1 → feedback → try 2, no re-recording before feedback. */
export const PART2_RECORD_COPY =
  'Listen to your recording, then check it to get feedback. You can try again after the feedback.';
/** Each Part 2 note box holds about 20 characters (1–2 key words). */
export const PART2_NOTE_MAX_CHARS = 20;
/** The speaking header, in sentence case. The only total on the page is "Step 1 of 6". */
export const SPEAKING_HEADER = 'Speaking · Parts 2 and 3 count for the week';
/** Part 1 warm-up header and body (Part 1 never counts for the week). */
export const PART1_HEADER = (week) => `Part 1 · Optional warm-up · Doesn't count for Week ${week}`;
export const PART1_WARMUP_COPY =
  'Answer each question aloud for about 30 seconds. Give one reason or example.';
/** Shown under every Part 1 question. */
export const PART1_GOOD_ANSWER = 'A good answer covers every part of the question, adds one detail and says why.';

/** The structure line printed on the card for each part, verbatim. */
export const PLAN_STRUCTURES = {
  part2: 'say what/when/why + one example',
  part3: 'suggest, react, decide',
};

/**
 * Fixed goal lines. They deliberately do not repeat the cue card or the
 * discuss-and-decide topic: those already have their own place on the page,
 * and a fixed line keeps the card working for every week.
 */
export const PLAN_GOALS = {
  part3Discuss: 'discuss the options with your partner and agree on a choice together',
  part3Free: 'keep a natural conversation going and answer your partner',
};

/** The goal line for the talk, with the week's length. */
export function part2PlanGoal(week) {
  return `record one clear ${talkLength(week).before} long turn that covers the main points`;
}

/** Sayable B1 phrases for the card when the week has no phrases to show yet. */
const FALLBACK_PLAN_PHRASES = {
  part2: ["I'd like to talk about", 'It happened when', 'For example'],
  part3: ['I think', "That's a good point, but", 'So, shall we go with'],
};

/**
 * Always exactly three key phrases: the week's own phrases lead, and generic
 * planning phrases top the list up so the card never shows an empty row.
 */
export function planKeyPhrases(part, weekPhrases = []) {
  const fallback = FALLBACK_PLAN_PHRASES[part === 'part2' ? 'part2' : 'part3'];
  if (part === 'part3') return [...fallback];
  const week = (Array.isArray(weekPhrases) ? weekPhrases : [])
    .filter((phrase) => typeof phrase === 'string' && phrase.trim())
    .map((phrase) => phrase.trim())
    .slice(0, 3);
  return [...week, ...fallback.filter((phrase) => !week.includes(phrase))].slice(0, 3);
}

/** The structure line for the card, or null for an unknown part. */
export function planStructureLine(part) {
  return PLAN_STRUCTURES[part] ?? null;
}

/**
 * The goal line for a Part 3 card. A discuss-and-decide conversation has a
 * decision to reach; a free role-play only has a conversation to keep going.
 */
export function part3PlanGoal(discussAndDecide) {
  return discussAndDecide ? PLAN_GOALS.part3Discuss : PLAN_GOALS.part3Free;
}

/**
 * The extra recorded turn after the decision. The transcript joins the
 * discussion turns in the feedback, and the recording itself is an ordinary
 * `speaking_part3_turns` row (12-turn cap, Delete my data coverage).
 */
export const PART3_REPORT_PROMPT = 'Tell me what you decided and why (about 30 seconds).';

/** The three quick ratings taken before the AI feedback is requested. */
export const SELF_CHECK_ITEMS = [
  { id: 'clear', label: 'I spoke clearly' },
  { id: 'reacted', label: 'I reacted to my partner' },
  { id: 'phrases', label: "I used this week's phrases" },
];

/** 😐 / 🙂 / 😀, worst to best, mapped to 1 / 2 / 3. */
export const SELF_CHECK_RATINGS = [
  { value: 1, emoji: '😐', word: 'Not yet' },
  { value: 2, emoji: '🙂', word: 'Good' },
  { value: 3, emoji: '😀', word: 'Great' },
];

/** The rated items, in order, as `label + emoji` lines for the feedback card. */
export function selfCheckSummaryLines(ratings) {
  const byId = new Map(
    Object.entries(ratings && typeof ratings === 'object' ? ratings : {})
      .map(([id, value]) => [id, Number(value)]),
  );
  return SELF_CHECK_ITEMS.flatMap((item) => {
    const rating = SELF_CHECK_RATINGS.find((entry) => entry.value === byId.get(item.id));
    return rating ? [{ id: item.id, label: item.label, emoji: rating.emoji, word: rating.word }] : [];
  });
}

/**
 * B1, positive-first wording for the two Part 3 interaction facts. Every
 * "yes" sentence leads with what the learner did; every "not yet" sentence
 * leads with what went well and only then suggests the next step. None of
 * them mentions pronunciation — that is the teacher's job.
 */
export const PART3_INTERACTION_NOTES = {
  followUp: {
    yes: 'You asked your partner a follow-up question — that kept the conversation going.',
    notYet: 'You kept the conversation going. Next time, try asking your partner a follow-up question too.',
  },
  disagreement: {
    yes: "You answered your partner's disagreement and kept the discussion friendly.",
    notYet: 'You stayed friendly throughout. Next time, answer straight away when your partner disagrees.',
  },
};

/** One positive-first sentence for a Part 3 interaction fact. */
export function part3InteractionNote(kind, present) {
  const notes = PART3_INTERACTION_NOTES[kind];
  if (!notes) return '';
  return present ? notes.yes : notes.notYet;
}

/** "a", "a and b", "a, b and c". */
const inWords = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '');

/**
 * What the learner did in Part 3. A number appears only for question marks
 * that are in the transcript. It never says "0 questions", and it never says
 * how many options: the app can miss one (pilot check). It is facts only: advice
 * is in part3MoreIdeas().
 */
export function part3TurnFacts({ questionsAsked = 0, mentionedOptions = [], decisionChecked = false } = {}) {
  return [
    questionsAsked > 0 ? `You asked ${questionsAsked} ${questionsAsked === 1 ? 'question' : 'questions'}.` : '',
    mentionedOptions.length ? `You talked about ${inWords(mentionedOptions.map((option) => knownOptionPhrase(option)))}.` : '',
    decisionChecked ? 'You checked the decision with your partner.' : '',
  ].filter(Boolean).join(' ');
}

/** The tip on its own: what the learner talked about is in the line above it. */
function part3Tip(discourseTip) {
  const tip = String(discourseTip ?? '').trim();
  // Older saved tips: "You mentioned 2 options (…); bring in another option …"
  const another = /^You mentioned .*?; (bring in another option.*)$/.exec(tip);
  if (another) return `Next time, ${another[1]}`;
  return tip.replace(/^You talked about .*?\. (?=Next time, )/, '')
    .replace('Next time, compare it with another option', 'Next time, compare your option with another one');
}

/**
 * The facts in "Talking with your partner". Feedback saved before this wording
 * has "You used: I think ×2; … ×0 / Try next time: …" in one line. It is read
 * here and shown in the new way; the saved row is not changed.
 */
export function part3PartnerLines(feedback) {
  const line = String(feedback?.phraseLine ?? '');
  const [before] = line.split('Try next time:');
  const counts = Array.isArray(feedback?.keyPhrases)
    ? feedback.keyPhrases
    : [...before.replace(/^You used:/, '').matchAll(/\s*(.+?) ×(\d+)(?:;|\s*\/|\s*$)/g)].map(([, phrase, count]) => ({ phrase, count: Number(count) }));
  const used = counts.filter((item) => item?.count > 0).map((item) => `“${item.phrase}”`);
  return {
    used: used.length ? `You used: ${inWords(used)}.` : '',
    facts: part3TurnFacts(feedback ?? {}),
  };
}

const plainAdvice = (text) => String(text ?? '').toLowerCase().replace(/[’]/g, "'").replace(/^next time,\s*/, '').replace(/[^\p{L}\p{N}']+/gu, ' ').trim();

/** What one piece of Part 3 advice is about. The first match is its main point. */
function adviceTopic(text) {
  const advice = plainAdvice(text);
  if (/\bshall we go with\b|\bcheck (?:the decision|that your partner agrees)\b/.test(advice)) return 'decision';
  if (/\bpartner's opinion\b|\bwhat do you think\b|\bask your partner\b/.test(advice)) return 'ask';
  if (/\bgood point\b.*\bbut\b|\bdon't agree\b/.test(advice)) return 'disagree';
  if (/\bcompare\b|\bbetter than\b/.test(advice)) return 'compare';
  if (/\breason\b/.test(advice)) return 'reason';
  return '';
}

/**
 * The phrase to try, in sentences: an arrow is for a correction, and the
 * learner's sentence was not wrong. The topic comes from the phrase itself, never
 * from the learner's own words around it.
 */
function phraseIdea(phraseLine) {
  const [, after = ''] = String(phraseLine ?? '').split('Try next time:');
  const text = after.trim().replace(/^Next time, try: /, '');
  if (!text) return null;
  const [said, better] = text.split(/\s*→\s*/);
  const phrase = better ?? said;
  const topic = /^(?:Use )?[“"]?So, shall we\b/i.test(phrase) ? 'decision'
    : /^(?:Use )?[“"]?That['’]s a good point,? but\b/i.test(phrase) ? 'disagree'
      : /\bwhat do you think\?[”"]?/i.test(phrase) ? 'ask' : '';
  if (better) return { topic, text: `You said ${said}. You can also say ${better}` };
  return { topic, text: /^[“"]/.test(said) ? `You can say ${said}` : said };
}

/**
 * "More ideas for next time": the saved advice that is not already the main
 * advice (`main`, "One thing to try next time"). Each idea is shown once. How
 * the advice was chosen and what is saved do not change.
 */
export function part3MoreIdeas(feedback, main = '') {
  if (!feedback) return [];
  const tip = part3Tip(feedback.discourseTip).replace(/^Next time, (\p{L})/u, (_, letter) => letter.toUpperCase());
  const mainText = plainAdvice(part3Tip(main));
  const seen = new Set([adviceTopic(main)].filter(Boolean));
  return [
    phraseIdea(feedback.phraseLine),
    feedback.decisionChecked ? null : { topic: 'decision', text: 'Check the decision with your partner.' },
    tip ? { topic: adviceTopic(tip), text: tip } : null,
  ].filter((idea) => {
    if (!idea || plainAdvice(idea.text) === mainText || (idea.topic && seen.has(idea.topic))) return false;
    if (idea.topic) seen.add(idea.topic);
    return true;
  }).map((idea) => idea.text);
}

/**
 * The server saves the main advice and the tip in the score cards too. True when
 * a card's "Next step" is one of them, so it is not shown a second time.
 */
export function part3AdviceShown(text, feedback, main = '') {
  const advice = plainAdvice(text);
  return [main, feedback?.nextStep, feedback?.discourseTip].some((shown) => shown && plainAdvice(shown) === advice);
}
