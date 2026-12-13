export type LabTopicSource = 'week' | 'extra';
export type LabTopicPlanStep = { step: string; language: string };
export type LabSpeakingTopic = {
  id: string;
  week: number;
  source: LabTopicSource;
  sourceLabel: string;
  prompt: string;
  plan: LabTopicPlanStep[];
  phrases: string[];
  checklist: string[];
  grammarFocus: string;
  pronunciationTip: string;
};
export const LAB_TOPIC_MIN_PER_WEEK: number;
export function labWeekTaskTopic(week: number): Omit<LabSpeakingTopic, 'sourceLabel' | 'grammarFocus' | 'pronunciationTip'> | null;
export function labBankTopicsForWeek(week: number): Omit<LabSpeakingTopic, 'sourceLabel' | 'grammarFocus' | 'pronunciationTip'>[];
export function labTopicPool(unlockedWeeks: number[], currentWeek?: number): LabSpeakingTopic[];
export function defaultLabTopic(pool: LabSpeakingTopic[], currentWeek: number): LabSpeakingTopic | null;
export function buildLabTopics(input: { unlockedWeeks: number[]; currentWeek: number }): {
  pool: LabSpeakingTopic[];
  defaultTopicId: string | null;
};
