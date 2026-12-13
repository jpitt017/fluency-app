export function selectedFeedbackEdit(kind: 'writing' | 'attempt' | 'take', row: unknown, index: number): { before: string; after: string } | null;

/** The Review cards that belong to a reported feedback edit (task 37 · F5). */
export function relatedReviewCards(
  cards: Array<{
    id: string;
    learner_error_id?: string | null;
    prompt_sentence?: string;
    corrected_sentence?: string;
    suspended?: boolean;
  }>,
  edit: { before: string; after: string } | null | undefined,
  relatedErrorIds?: Set<string>,
): Array<{ id: string }>;

/** Hide this learner's Review cards that belong to a reported edit. */
export function hideRelatedReviewCards(
  admin: { from: (table: string) => unknown },
  params: { userId: string; feedbackId: string; edit: { before: string; after: string } },
): Promise<string[]>;
