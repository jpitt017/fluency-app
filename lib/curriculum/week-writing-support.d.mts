export interface UsefulLanguagePhrase {
  phrase: string;
  paragraph: number;
  example: string;
}

/** Legacy plain strings remain valid; they have no paragraph or example. */
export type UsefulLanguageEntry = string | UsefulLanguagePhrase;

export interface NormalizedUsefulLanguagePhrase {
  phrase: string;
  paragraph: number | null;
  example: string;
}

export interface ParagraphPlanPrompt {
  paragraph: number;
  prompt: string;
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
  planFrame?: string[],
  usefulLanguage?: UsefulLanguageEntry[],
  weekNumber?: number | null,
): ParagraphPlanPrompt[];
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
