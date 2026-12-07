/** Only feedback for an item this learner has already checked. */
export type SavedInputAnswer = {
  correct: boolean;
  nearly?: boolean;
  reason: string | null;
  sourceLine?: string | null;
  verdict?: 'correct' | 'nearly' | 'wrong' | 'retry';
  retry?: boolean;
  tries?: number;
  maxTries?: number;
  withHelp?: boolean;
  answer?: string;
  correctAnswer?: string | null;
  correctSentence?: string | null;
  hint?: string | null;
  whyNot?: string | null;
  addedToReview?: boolean;
};

export type SavedInputAnswers = Record<string, SavedInputAnswer>;
