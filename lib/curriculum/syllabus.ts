/**
 * Two-stage B1 → B2 syllabus.
 *
 * The JSON document under supabase-b1-b2/content/curriculum is the single
 * source of truth for the learner and curriculum routes. The rows seeded into
 * Supabase (`syllabus_weeks`, `syllabus_checkpoints`) are old copies that the
 * app does not read, so a page never waits for them.
 */
import syllabusJson from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json';

export type RequirementKind = 'optional' | 'either' | 'required' | 'recommended';

export interface SyllabusCourse {
  title: string;
  summary: string;
  audience: string;
  disclaimer: string;
  start: string;
  pace: string;
  totalWeeks: number;
  totalHours: number;
}

export interface SyllabusStage {
  number: number;
  slug: string;
  title: string;
  weekRange: string;
  weekStart: number;
  weekEnd: number;
  weeks: number;
  hours: number;
  startingLevel: string;
  aim: string;
  grammar: string;
  vocabulary: string;
  listeningReading: string;
  speaking: string;
  writing: string;
  extraInput: string;
  checkpoints: number[];
  phases: { weeks: string; focus: string; pronunciationFocus: string }[];
}

export interface WeekCefr {
  canDo: string;
  scale: string;
  level: string;
}

export interface WeekMediation {
  prompt: string;
  source: string;
  output: string;
  scale: string;
  level: string;
  time: string;
  requirement: string;
  requirementKind: RequirementKind;
  countsTowardsUnlocking: boolean;
  feedback: string;
}

export interface SyllabusWeek {
  number: number;
  stage: number;
  phase: string;
  theme: string;
  mainGrammar: string;
  secondaryGrammarLabel: string;
  secondaryGrammar: string | null;
  skillsFocus: string | null;
  cefr: WeekCefr;
  grammar?: { stretch: boolean; structures: string; marking: string };
  mediation?: WeekMediation;
  /** A draft Part 3 role-play for a later week (Task 49 · 7.6). */
  conversationScenario?: { title: string; releaseStage: 'draft'; partnerRule: string };
  /** Extra listening and reading themes besides the week's own (7.7). */
  extraInputThemes?: string[];
}

export interface WeeklyTask {
  key: string;
  title: string;
  time: string;
  requirement: string;
  requirementKind: RequirementKind;
  order: string;
  href: string;
}

export interface SkillLadderLevel {
  weeks: string;
  value: string;
}

export interface SkillLadder {
  key: string;
  label: string;
  levels: SkillLadderLevel[];
}

export interface SyllabusCheckpoint {
  number: number;
  stage: number;
  afterWeek: number;
  code: string;
  assessed: string;
}

export interface SyllabusDocument {
  version: string;
  source: string;
  course: SyllabusCourse;
  placement: {
    summary: string;
    components: string[];
    belowB1: string;
    outcomes: string[];
  };
  stages: SyllabusStage[];
  weeklyTasks: WeeklyTask[];
  progression: { rule: string; details: string; target: string; feedback: string };
  skillLadders: SkillLadder[];
  weeks: SyllabusWeek[];
  checkpoints: SyllabusCheckpoint[];
  externalAssessments: { code: string; title: string; when: string; description: string }[];
  marking: {
    summary: string;
    onTargetLevel: { weeks: string; level: string }[];
  };
  certificate: string;
  nextSteps: { after: string; condition: string; next: string }[];
  principles: string[];
  adaptation: Record<string, string>;
  aiAndData: string[];
  teachers: string[];
}

export const syllabus = syllabusJson as unknown as SyllabusDocument;

export function getStage(stageNumber: number): SyllabusStage | undefined {
  return syllabus.stages.find((stage) => stage.number === stageNumber);
}

export function getWeek(weekNumber: number): SyllabusWeek | undefined {
  return syllabus.weeks.find((week) => week.number === weekNumber);
}

/** Learner-facing week selector; clamps unknown values to Week 1. */
export function learnerWeekFromParam(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 32 ? parsed : 1;
}

export function weeksForStage(stageNumber: number): SyllabusWeek[] {
  return syllabus.weeks.filter((week) => week.stage === stageNumber);
}

export function stageForWeek(weekNumber: number): SyllabusStage | undefined {
  return getStage(getWeek(weekNumber)?.stage ?? 0);
}

export function phaseForWeek(weekNumber: number): { weeks: string; focus: string; pronunciationFocus: string } | undefined {
  const stage = stageForWeek(weekNumber);
  const phase = getWeek(weekNumber)?.phase;
  return stage?.phases.find((item) => item.weeks === phase);
}

export function onTargetLevelForWeek(weekNumber: number): string {
  const band = syllabus.marking.onTargetLevel.find(({ weeks }) => {
    const [start, end] = weeks.split('–').map(Number);
    return weekNumber >= start && weekNumber <= end;
  });
  return band?.level ?? '—';
}

export function levelForWeek(ladder: SkillLadder, weekNumber: number): SkillLadderLevel | undefined {
  return ladder.levels.find((level) => {
    const [start, end] = level.weeks.split('-').map(Number);
    return weekNumber >= start && weekNumber <= (end ?? start);
  });
}

export function skillLevelsForWeek(weekNumber: number): Record<string, string> {
  return Object.fromEntries(
    syllabus.skillLadders.map((ladder) => [ladder.key, levelForWeek(ladder, weekNumber)?.value ?? '—']),
  );
}

export function checkpointAfterWeek(weekNumber: number): SyllabusCheckpoint | undefined {
  return syllabus.checkpoints.find((checkpoint) => checkpoint.afterWeek === weekNumber);
}

export function checkpointForStage(stageNumber: number): SyllabusCheckpoint[] {
  return syllabus.checkpoints.filter((checkpoint) => checkpoint.stage === stageNumber);
}

export interface SyllabusContent {
  weeks: SyllabusWeek[];
  checkpoints: SyllabusCheckpoint[];
}

/** The whole syllabus. The week argument is kept for the pages that name one. */
export async function loadSyllabusContent(weekNumber?: number): Promise<SyllabusContent> {
  const week = weekNumber === undefined ? undefined : syllabus.weeks.find((item) => item.number === weekNumber);
  return { weeks: week ? [week] : syllabus.weeks, checkpoints: syllabus.checkpoints };
}
