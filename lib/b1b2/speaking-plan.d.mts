export type SpeakingPlanPart = 'part2' | 'part3';
export type PlanGoalKey = 'part3Discuss' | 'part3Free';

export function PART2_HEADER(week: number): string;
export function PART2_RECORD_HEADER(week: number): string;
export function part2PlanGoal(week?: number | null): string;
export const PART2_PLAN_COPY: string;
export const PART2_PLAN_SECONDS: number;
export const PART2_PLAN_TIMER_START: string;
export const PART2_PLAN_TIMER_DONE: string;
export function formatPlanTime(seconds: number): string;
export const PART2_LISTEN_COPY: string;
export const PART2_RECORD_COPY: string;
export const PART2_NOTE_MAX_CHARS: number;
export const SPEAKING_HEADER: string;
export function PART1_HEADER(week: number): string;
export const PART1_WARMUP_COPY: string;
export const PART1_GOOD_ANSWER: string;
export const PLAN_STRUCTURES: Record<SpeakingPlanPart, string>;
export const PLAN_GOALS: Record<PlanGoalKey, string>;
export const PART3_REPORT_PROMPT: string;

export type SelfCheckItemId = 'clear' | 'reacted' | 'phrases';
export type SelfCheckItem = { id: SelfCheckItemId; label: string };
export type SelfCheckRating = { value: 1 | 2 | 3; emoji: string; word: string };
export type SelfCheckSummaryLine = { id: SelfCheckItemId; label: string; emoji: string; word: string };

export const SELF_CHECK_ITEMS: SelfCheckItem[];
export const SELF_CHECK_RATINGS: SelfCheckRating[];
export const PART3_INTERACTION_NOTES: Record<
  'followUp' | 'disagreement',
  { yes: string; notYet: string }
>;

export function planKeyPhrases(part: SpeakingPlanPart, weekPhrases?: string[]): string[];
export function planStructureLine(part: SpeakingPlanPart): string | null;
export function part3PlanGoal(discussAndDecide: { decisionTask?: string } | null | undefined): string;
export function selfCheckSummaryLines(ratings: Record<string, number> | null | undefined): SelfCheckSummaryLine[];
export function part3InteractionNote(kind: 'followUp' | 'disagreement', present: boolean): string;
export function part3PartnerLines(feedback: {
  phraseLine?: string; keyPhrases?: Array<{ phrase: string; count: number }>; discourseTip?: string;
  questionsAsked?: number; mentionedOptions?: string[]; decisionChecked?: boolean;
} | null | undefined): { used: string; facts: string };
type Part3SavedAdvice = { phraseLine?: string; nextStep?: string; discourseTip?: string; decisionChecked?: boolean };
export function part3MoreIdeas(feedback: Part3SavedAdvice | null | undefined, main?: string): string[];
export function part3AdviceShown(text: string, feedback: Part3SavedAdvice | null | undefined, main?: string): boolean;
export function part3TurnFacts(feedback: { questionsAsked?: number; mentionedOptions?: string[]; decisionChecked?: boolean }): string;
