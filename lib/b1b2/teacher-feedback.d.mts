export type FeedbackTarget = 'writing' | 'take' | 'attempt' | 'part3';
export type FeedbackErrorCategory =
  | 'article'
  | 'preposition'
  | 'tense'
  | 'collocation'
  | 'word_order'
  | 'connector'
  | 'subject_verb'
  | 'countable_uncountable'
  | 'modal_verb'
  | 'spelling'
  | 'punctuation'
  | 'word_choice'
  | 'other';

export type TeacherMistakeInput = {
  original: string;
  corrected: string;
  category: FeedbackErrorCategory;
  explanation?: string;
};

export type TeacherFeedbackRow = {
  id: string;
  ownerId: string;
  kind: 'writing' | 'speaking';
  targetKey: string;
  weekNumber: number | null;
  comment: string;
  teacherName: string;
  createdAt: string;
};

export const FEEDBACK_TARGETS: FeedbackTarget[];
export const MAX_FEEDBACK_COMMENT: number;
export const MAX_FEEDBACK_MISTAKES: number;
export const FEEDBACK_ERROR_CATEGORIES: FeedbackErrorCategory[];
export const FEEDBACK_ERROR_CATEGORY_LABELS: Record<FeedbackErrorCategory, string>;

export function isFeedbackTarget(value: unknown): value is FeedbackTarget;

export function normalizeTeacherComment(
  raw: unknown,
): { ok: true; comment: string } | { ok: false; error: string };

export function normalizeTeacherMistakes(
  raw: unknown,
): { ok: true; mistakes: TeacherMistakeInput[] } | { ok: false; error: string };

export function feedbackTargetForRecord(kind: 'writing' | 'speaking', source?: string | null): FeedbackTarget;

export function teacherFeedbackHeading(teacherName: string | null | undefined): string;

export function feedbackAge(createdAt: string | Date, now?: Date): string;

export function unseenTeacherFeedbackCount(
  feedback: { createdAt: string }[],
  seenAt: string | null | undefined,
): number;

export function groupFeedbackByTarget(
  feedback: TeacherFeedbackRow[],
): Map<string, TeacherFeedbackRow[]>;

export function recordingTargetKey(recordingUrl: string | null | undefined): string | null;
