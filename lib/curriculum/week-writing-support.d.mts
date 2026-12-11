export interface UsefulLanguagePhrase {
  phrase: string;
  paragraph: number;
  example: string;
}

/** Legacy plain strings remain valid; they have no paragraph or example. */
export type UsefulLanguageEntry = string | UsefulLanguagePhrase;

export interface WritingPlanParagraph {
  paragraph: `P${1 | 2 | 3 | 4}`;
  whatToSay: string;
  language: string[];
}

/** Examples are keyed by the exact featured word or phrase. */
export type WritingFeaturedExamples = Record<string, string[]>;

export interface WritingSelfCheckCriterion {
  id: 'content' | 'paragraphs' | 'language';
  label: string;
  reminder: string;
}

export interface NormalizedUsefulLanguagePhrase {
  phrase: string;
  paragraph: number | null;
  example: string;
}

export interface ParagraphPlanPrompt {
  paragraph: number;
  label: string;
  description: string;
  prompt: string;
  /** The plan's language, shown in grey under what to say. */
  language: string[];
  /** Phrase-only list kept for existing callers. */
  starters: string[];
  /** The same starters with their optional paragraph and grey example. */
  entries: NormalizedUsefulLanguagePhrase[];
}

export interface ModelPhraseHighlight {
  substring: string;
  label: string;
  explanation: string;
}

export interface WeekWordRange {
  min: number;
  max: number;
  capUnder: number;
  warnOver: number;
}

export declare function plainGrammarTargetsForWeek(
  weekNumber?: number | null,
  rawGrammar?: string | null,
): string[];
export declare function targetWordsForWeek(
  featuredWords?: string[],
  linkers?: string[],
): string[];
export declare function starterInsertText(template: string): string;
export declare function normalizeUsefulLanguage(
  usefulLanguage?: UsefulLanguageEntry[],
): NormalizedUsefulLanguagePhrase[];
export declare function repeatedModelSentences(
  example: string,
  modelAnswer: string,
): string[];
export declare function buildParagraphPlanPrompts(
  planFrame?: Array<WritingPlanParagraph | string>,
  usefulLanguage?: UsefulLanguageEntry[],
  weekNumber?: number | null,
): ParagraphPlanPrompt[];
export declare function writingSelfCheckCriteria(options?: {
  requiredPoints?: string[];
  planFrame?: Array<WritingPlanParagraph | string>;
  linkers?: string[];
  targetGrammar?: string[];
  targetWords?: string[];
}): WritingSelfCheckCriterion[];
export declare function filterTaskMatchingGrammarIdeas(
  grammarIdeas?: string[],
  weekNumber?: number | null,
  targetWords?: string[],
): string[];
export declare function highlightModelAnswer(
  modelAnswer: string,
  weekNumber?: number | null,
  linkers?: string[],
): ModelPhraseHighlight[];
export declare function wordRangeForWeek(weekNumber?: number | null): WeekWordRange;

export declare function draftMostlyCopiesExamples(draft: string, usefulLanguage?: UsefulLanguageEntry[]): boolean;
