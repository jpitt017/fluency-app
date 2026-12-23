/**
 * Task 49 · 7.9: "My work" shows one card per speaking task.
 *
 * A Part 3 discussion is saved as one row per turn plus one evaluated attempt.
 * They become ONE card: the turns go in a fold and the attempt gives the
 * feedback. Weekly talks and Practice recordings keep one card per try.
 */
const PART_NAMES = {
  questions_about_you: 'Part 1 · Questions about you',
  long_turn: 'Part 2 · Your talk',
  discuss_and_decide: 'Part 3 · Discussion',
  follow_up: 'Part 4 · Follow-up questions',
};
const TRY = { first: 1, second: 2, retry: 2 };

const partOf = (item) => (typeof item?.feedback?.partType === 'string' ? item.feedback.partType : null);
const newest = (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);

/** "Week 1 · Part 2 · Your talk", "Week 1 · Part 3 · Discussion", "Practice · Speaking". */
export function speakingTaskName(item) {
  const part = item.kind === 'part3' ? 'discuss_and_decide'
    : partOf(item) ?? (item.kind === 'take' || item.source === 'week' ? 'long_turn' : null);
  const place = item.weekNumber ? `Week ${item.weekNumber}` : 'Practice';
  return `${place} · ${PART_NAMES[part] ?? 'Speaking'}`;
}

/** Group saved recordings (loadRecordings) into cards, newest first. */
export function speakingWorkCards(recordings) {
  const items = Array.isArray(recordings) ? recordings.filter(Boolean) : [];
  const cards = [];
  const discussions = new Map();
  for (const item of items) {
    if (item.kind === 'part3' && item.weekNumber) {
      const list = discussions.get(item.weekNumber) ?? [];
      list.push(item);
      discussions.set(item.weekNumber, list);
    }
  }
  const usedAttempts = new Set();
  for (const [week, list] of discussions) {
    const turns = [...list].sort((a, b) => (a.turnIndex ?? 0) - (b.turnIndex ?? 0));
    const attempts = items.filter((item) => item.kind === 'attempt' && item.weekNumber === week && partOf(item) === 'discuss_and_decide').sort(newest);
    attempts.forEach((item) => usedAttempts.add(item));
    const createdAt = [...list, ...attempts].sort(newest)[0].createdAt;
    cards.push({
      id: `discussion-${week}`,
      name: speakingTaskName(turns[0]),
      tryNumber: null,
      weekNumber: week,
      createdAt,
      transcript: null,
      feedback: attempts[0]?.feedback ?? null,
      recordingUrl: '',
      // Every address a teacher's comment can point to for this discussion.
      targets: [...turns, ...attempts].map((item) => item.recordingUrl).filter(Boolean),
      turns: turns.map((turn) => ({
        turnIndex: turn.turnIndex ?? null,
        recordingUrl: turn.recordingUrl,
        transcript: turn.transcript ?? '',
        reply: turn.reply ?? '',
      })),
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
      targets: item.recordingUrl ? [item.recordingUrl] : [],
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

/** One line of feedback for a short list: the first fix, else the summary. */
export function oneLineSpeakingFeedback(feedback) {
  const { fixes } = savedSpeakingFeedback(feedback);
  if (fixes.length) return `Fix this: “${fixes[0].before}” → “${fixes[0].after}”`;
  return text(feedback?.nextStep) || text(feedback?.summary);
}
