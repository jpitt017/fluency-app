/**
 * Speaking saved to the learner's account for one week, outside the Part 2
 * flow (which WeekSpeakingSupport already lists from its own rows): the Part 1
 * warm-up, Part 3 turns and Part 4 follow-up checked on any device, plus
 * Practice recordings for the week. The week page renders these from the
 * server on every load, so a recording made on the computer also shows on the
 * phone — the same rows "My work" reads.
 *
 * Feedback follows the cards of "My work": one discussion has one feedback, on
 * the row of its newest check and never on a turn.
 */
import { hasSavedSpeakingFeedback, speakingWorkCards } from './portfolio-speaking.mjs';

const PART_LABELS = {
  questions_about_you: 'Part 1 answer',
  long_turn: 'Part 2 long turn (Practice)',
  discuss_and_decide: 'Part 3 discussion',
  follow_up: 'Part 4 answer',
};

/** The newest `limit` items, and every older answer that has feedback. */
export function weekSavedSpeakingItems(recordings, limit = 10) {
  if (!Array.isArray(recordings)) return [];
  // Each card keeps the feedback object of the row it came from.
  const turnsByFeedback = new Map(speakingWorkCards(recordings)
    .filter((card) => hasSavedSpeakingFeedback(card.feedback, card.turns))
    .map((card) => [card.feedback, card.turns]));
  return recordings
    .filter((item) => item && (item.kind === 'part3' || (item.kind === 'attempt' && item.source !== 'week')))
    .map((item, index) => {
      const partType = typeof item.feedback?.partType === 'string' ? item.feedback.partType : '';
      // From Week 5 a discussion in Practice has another topic than this page.
      const label = (item.kind === 'part3' ? 'Part 3 turn' : PART_LABELS[partType] ?? 'Practice recording')
        + (item.part3Source === 'labs' ? ' (Practice)' : '');
      const transcript = typeof item.transcript === 'string' ? item.transcript.trim() : '';
      const turns = turnsByFeedback.get(item.feedback);
      return {
        id: `${item.kind}:${item.recordingUrl || index}:${item.createdAt}`,
        label,
        deleted: item.deleted === true,
        href: typeof item.recordingUrl === 'string' && item.recordingUrl.startsWith('/api/') ? item.recordingUrl : null,
        transcript: transcript.length > 280 ? `${transcript.slice(0, 277)}…` : transcript,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
        feedback: turns ? item.feedback : null,
        turns: turns ?? [],
      };
    })
    .filter((item) => item.href || item.transcript || item.feedback)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .filter((item, index) => index < limit || item.feedback);
}
