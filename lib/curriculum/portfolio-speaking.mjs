/**
 * Task 49 · 7.9: "My work" shows one card per speaking task.
 *
 * A Part 3 discussion is saved as one row per turn plus one evaluated attempt.
 * They become ONE card: the turns go in a fold and the attempt gives the
 * feedback. A discussion repeated a year later is a new card. From Week 5 the
 * week page and Practice have different topics, so each has its own card.
 * Weekly talks and Practice recordings keep one card per try.
 */
import { decisionChecked } from '../b1b2/part3-feedback.mjs';
import { part3Discussions } from '../b1b2/speaking-part3.mjs';

const PART_NAMES = {
  questions_about_you: 'Part 1 · Questions about you',
  long_turn: 'Part 2 · Your talk',
  discuss_and_decide: 'Part 3 · Discussion',
  follow_up: 'Part 4 · Follow-up questions',
};
const TRY = { first: 1, second: 2, retry: 2 };

const partOf = (item) => (typeof item?.feedback?.partType === 'string' ? item.feedback.partType : null);
const newest = (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);

/** "Week 1 · Part 2 · Your talk", "Week 5 · Part 3 · Discussion (Practice)", "Practice · Speaking". */
export function speakingTaskName(item) {
  const part = item.kind === 'part3' ? 'discuss_and_decide'
    : partOf(item) ?? (item.kind === 'take' || item.source === 'week' ? 'long_turn' : null);
  const place = item.weekNumber ? `Week ${item.weekNumber}` : 'Practice';
  return `${place} · ${PART_NAMES[part] ?? 'Speaking'}${item.part3Source === 'labs' ? ' (Practice)' : ''}`;
}

/** Group saved recordings (loadRecordings) into cards, newest first. */
export function speakingWorkCards(recordings) {
  const items = Array.isArray(recordings) ? recordings.filter(Boolean) : [];
  const cards = [];
  const discussions = new Map();
  for (const item of items) {
    if (item.kind === 'part3' && item.weekNumber) {
      // A turn saved before the app knew its place keeps a card of its own.
      const key = `${item.weekNumber}${item.part3Source === 'labs' ? '-practice' : item.part3Source === null ? '-earlier' : ''}`;
      const list = discussions.get(key) ?? [];
      list.push(item);
      discussions.set(key, list);
    }
  }
  const usedAttempts = new Set();
  for (const [key, list] of discussions) {
    const { weekNumber: week, part3Source } = list[0];
    const rounds = part3Discussions(
      [...list].sort((a, b) => (a.turnIndex ?? 0) - (b.turnIndex ?? 0)),
      (turn) => turn.createdAt,
    );
    const weekAttempts = items.filter((item) => item.kind === 'attempt' && item.weekNumber === week
      && partOf(item) === 'discuss_and_decide' && item.part3Source === part3Source).sort(newest);
    rounds.forEach((turns, round) => {
      // Feedback belongs to the discussion that was open when it was given.
      const nextStart = rounds[round + 1]?.[0].createdAt;
      const attempts = weekAttempts.filter((item) => !usedAttempts.has(item) && (!nextStart || item.createdAt < nextStart));
      attempts.forEach((item) => usedAttempts.add(item));
      const createdAt = [...turns, ...attempts].sort(newest)[0].createdAt;
      cards.push({
        id: round === 0 ? `discussion-${key}` : `discussion-${key}-${round + 1}`,
        name: speakingTaskName(turns[0]),
        tryNumber: null,
        weekNumber: week,
        createdAt,
        transcript: null,
        feedback: attempts[0]?.feedback ?? null,
        recordingUrl: '',
        deleted: false,
        // Every row a teacher's comment can be on, with or without its audio.
        targets: [...turns, ...attempts].map((item) => item.targetKey).filter(Boolean),
        turns: turns.map((turn) => ({
          turnIndex: turn.turnIndex ?? null,
          recordingUrl: turn.recordingUrl,
          transcript: turn.transcript ?? '',
          reply: turn.reply ?? '',
          deleted: turn.deleted === true,
        })),
      });
    });
  }
  for (const item of items) {
    if (item.kind === 'part3' || usedAttempts.has(item)) continue;
    cards.push({
      id: `${item.kind}-${item.recordingUrl || 'text'}-${item.createdAt}`,
      name: speakingTaskName(item),
      tryNumber: TRY[item.takeKind] ?? null,
      weekNumber: item.weekNumber,
      createdAt: item.createdAt,
      transcript: item.transcript,
      feedback: item.feedback,
      recordingUrl: item.recordingUrl,
      deleted: item.deleted === true,
      targets: item.targetKey ? [item.targetKey] : [],
      turns: [],
    });
  }
  return cards.sort(newest);
}

/** The learner's first saved talk with audio, for the Week 4 comparison. */
export function firstTalkCard(cards) {
  return [...cards].reverse().find((card) => card.recordingUrl && / · Part 2 · /.test(card.name) && (card.weekNumber ?? 0) < 4) ?? null;
}

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '');

/**
 * The saved feedback in the four parts the learner saw: Fix these, Better,
 * Sounds and This week's grammar. Empty parts are left out.
 */
export function savedSpeakingFeedback(feedback) {
  const value = feedback && typeof feedback === 'object' ? feedback : {};
  const list = (items) => (Array.isArray(items) ? items.filter((item) => item && typeof item === 'object') : []);
  const fixesFrom = [
    list(value.part3Feedback?.corrections).map((item) => ({ before: text(item.before), after: text(item.after), reason: text(item.reason) })),
    list(value.tryTwoFixes).map((item) => ({ before: text(item.before), after: text(item.after), reason: text(item.reason) })),
    list(value.corrections).map((item) => ({ before: text(item.original), after: text(item.corrected_sentence), reason: text(item.explanation) })),
  ].map((items) => items.filter((item) => item.before && item.after && item.before !== item.after));
  return {
    fixes: (fixesFrom.find((items) => items.length) ?? []).slice(0, 3),
    better: text(value.wordsToBetter?.text) || text(value.improvedResponse),
    sounds: list(value.pronunciation?.hardWords).map((item) => ({ word: text(item.word), sentence: text(item.sentence) })).filter((item) => item.word).slice(0, 3),
    grammar: list(value.targetChecklist).map((item) => ({ form: text(item.form), used: item.used === true, quote: text(item.quote), tried: text(item.tried) })).filter((item) => item.form),
    grammarTip: text(value.grammarTip),
  };
}

/**
 * The saved summary, without the counts that older Part 3 feedback has. They
 * could be wrong ("You asked 12 questions"), so they are not shown again.
 * Older feedback also said "checked the decision" for "I agree". The saved turns
 * decide with today's rule; the saved row is not changed.
 */
export function savedSpeakingSummary(feedback, turns = []) {
  const said = (Array.isArray(turns) ? turns : []).map((turn) => text(turn?.transcript)).filter(Boolean);
  const mentioned = feedback?.part3Feedback?.mentionedOptions;
  const notChecked = said.length > 0 && !decisionChecked(said, Array.isArray(mentioned) ? mentioned : []);
  return text(feedback?.summary)
    .replace(/^(You asked your partner for opinions) and checked the decision\.$/, (whole, asked) => (notChecked ? `${asked}.` : whole))
    .replace(/^You asked \d+ questions? to keep the discussion moving\.$/, '')
    .replace(/^You discussed \d+ of the options: /, 'You talked about ');
}

/** Is there anything to show? The same rule as components/b1b2/SavedSpeakingFeedback. */
export function hasSavedSpeakingFeedback(feedback, turns = []) {
  const { fixes, better, sounds, grammar } = savedSpeakingFeedback(feedback);
  return Boolean(fixes.length || better || sounds.length || grammar.length || savedSpeakingSummary(feedback, turns));
}

/** One line of feedback for a short list: the first fix, else the summary. */
export function oneLineSpeakingFeedback(feedback, turns = []) {
  const { fixes } = savedSpeakingFeedback(feedback);
  if (fixes.length) return `Fix this: “${fixes[0].before}” → “${fixes[0].after}”`;
  return text(feedback?.nextStep) || savedSpeakingSummary(feedback, turns);
}
