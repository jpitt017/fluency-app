/**
 * How one answer card looks, from what the server has said so far.
 *
 * The browser holds no key: `correctAnswer` arrives with the mark, after the
 * learner has checked, so before that every card is only "idle" or "selected".
 */

const plain = (text) => String(text ?? '')
  .normalize('NFKC').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().replace(/\.$/, '').toLowerCase();

/** @param {{ option: string, selected: string, checked?: boolean, correct?: boolean, correctAnswer?: string | null }} input */
export function optionState({ option, selected, checked = false, correct = false, correctAnswer = null }) {
  const chosen = option === selected;
  if (!checked) return chosen ? 'selected' : 'idle';
  if (chosen) return correct ? 'correct' : 'wrong';
  if (!correct && correctAnswer && plain(option) === plain(correctAnswer)) return 'answer';
  return 'other';
}

/** The words beside the ✓ or ✗, so colour is never the only signal. */
export const OPTION_STATE_TEXT = Object.freeze({
  correct: 'Your answer: correct',
  wrong: 'Your answer: not right',
  answer: 'Correct answer',
});
