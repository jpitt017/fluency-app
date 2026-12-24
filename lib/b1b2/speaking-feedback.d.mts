export type StructureKind = 'although' | 'which' | 'so that' | 'because of' | 'present perfect' | 'time or if clause' | 'modal' | 'passive' | 'conditional' | 'future perfect' | 'past modal';
export type StructurePoint = { original: string; upgraded: string; explanation: string; structure: StructureKind };
export type Fluency = { wordCount: number; seconds: number | null; wordsPerMinute: number | null; pauses: number | null };
export type SoundTip = { word: string; label: string; tip: string };
export type CuePointEvidence = { label: string; quote: string };
export type CueChecklistItem = { label: string; covered: boolean; quote?: string };
export type ImprovedHighlight = { substring: string; label: string; explanation: string; before?: string };
export type UsedHighlightReport = { substring: string; label: string; used: boolean };
export type SpeakingAreaDetail = { score: number; strength: string; improvement: string };
export type SpeakingAreasPayload = {
  grammar_and_vocabulary: SpeakingAreaDetail;
  discourse_management: SpeakingAreaDetail;
  pronunciation: SpeakingAreaDetail | null;
  interactive_communication: SpeakingAreaDetail | null;
};
export type TranscriptionFixPair = { heard: string; intended: string };
export type CleanedTranscriptResult = { cleanedTranscript: string; repairedWords: string[] };
export type DiffSpan = { substring: string; before: string; start: number; end: number };
export type ShortSpeakingFeedback = {
  taskTips?: string[];
  targetChecklist?: Array<{ form: string; used: boolean; quote?: string; tried?: string }>;
  corrections?: Array<{ original?: string; corrected_sentence?: string }>;
  grammarTip?: string | null;
  transcript?: string;
  feedback?: string;
  summary?: string;
  nextStep?: string;
  improvedResponse?: string;
  highlights?: ImprovedHighlight[];
  usedHighlights?: UsedHighlightReport[];
  showExampleFirst?: boolean;
  examplePromptMessage?: string | null;
  areas?: SpeakingAreasPayload | null;
  teacherAreaMarks?: Partial<Record<'grammar_and_vocabulary' | 'discourse_management' | 'pronunciation' | 'interactive_communication', number>> | null;
  structure?: StructurePoint | null;
  fluency?: Fluency | null;
  soundTips?: SoundTip[];
  cuePoints?: CuePointEvidence[];
  cueChecklist?: CueChecklistItem[];
  /** Task 20 · Discuss and decide: whether the learner asked a follow-up
   * question and answered a disagreement. Null for every other part. */
  interaction?: { followUp: boolean; disagreement: boolean } | null;
  /** Part 3-only claims checked against the learner/partner transcript. */
  part3Feedback?: {
    questionsAsked: number;
    optionsIntroduced: number;
    mentionedOptions: string[];
    decisionChecked: boolean;
    partnerDisagreed: boolean;
    keyPhrases: Array<{ phrase: string; count: number }>;
    phraseLine: string;
    strength: string;
    nextStep: string;
    discourseTip: string;
    corrections: Array<{ before: string; after: string; reason: string }>;
    phrasesSelfRating: number | null;
    phrasesFirst: boolean;
  };
  /** Task 30 · "Your words → Better": the full transcript with EVERY error
   * corrected, or null when it could not be built (a fully corrected
   * version, or none). */
  wordsToBetter?: {
    text: string;
    changes: Array<{ before: string; after: string; reason: string }>;
  } | null;
  /** Task 30 · "Fix these in try 2": the top three ranked fixes (first take). */
  tryTwoFixes?: Array<{ before: string; after: string; reason: string }>;
  /** Task 30 · try-2 honesty: which try-2 fixes are really in this transcript.
   * `used: null` means "cannot tell" and is never shown as a ✓. */
  fixesUsed?: Array<{ before: string; after: string; used: boolean | null }>;
  /** Task 30 · pronunciation: at most three hard words with British IPA plus
   * unclear key phrases. Never a score, never a percentage. */
  pronunciation?: {
    hardWords: Array<{
      word: string;
      sentence?: string;
      ipa: string | null;
      audioUrl: string | null;
      reason: 'confidence' | 'keyPhrase';
      phrase?: string;
    }>;
    keyPhrases: Array<{
      phrase: string;
      ipa?: string;
      stress?: string;
      weakForms?: string;
      tip?: string;
    }>;
  } | null;
};
export const MAX_IMPROVED_HIGHLIGHTS: 3;
export function hasMeaninglessFiller(text: string): boolean;
export function stripMeaninglessFiller(text: string): string;
export function cleanTranscriptionArtifacts(rawTranscript: string, aiTranscriptionFixes?: TranscriptionFixPair[] | null): CleanedTranscriptResult;
export function structureUsed(text: string, structure: StructureKind | string): boolean;
export function sentenceList(text: string): string[];
export function structurePoint(raw: unknown, transcript: string, weekNumber?: number | null): StructurePoint | null;
export function fluencyFromWhisper(transcript: string, result: unknown): Fluency;
/** Task 34c · E1: a recording under ~2 seconds is not a take. */
export const MIN_USABLE_SPEECH_SECONDS: number;
export const NOT_HEARD_MESSAGE: string;
export function isTooShortRecording(fluency: { seconds?: number | null } | null | undefined): boolean;
export function soundTips(transcript: string, options?: { excludeWords?: Iterable<string>; weekNumber?: number | null }): SoundTip[];
export function visibleSoundTips(tips: unknown, weekNumber?: number | null): SoundTip[];
export function soundTipsForWeek(tips: unknown, weekNumber?: number | null): SoundTip[];
export function weekPronunciationWords(weekNumber?: number | null): Set<string>;
export function cuePointEvidence(raw: unknown, transcript: string, labels: string[]): CuePointEvidence[];
export function cueChecklistFromEvidence(rawCuePoints: unknown, transcript: string, labels: string[]): CueChecklistItem[];
export function diffChangedSpans(learnerTranscript: string, improvedResponse: string, excludeWords?: Iterable<string>): DiffSpan[];
export function validateImprovedHighlights(
  rawHighlights: unknown,
  improvedResponse: string,
  weekNumber?: number | null,
  options?: {
    learnerTranscript?: string | null;
    excludeWords?: Iterable<string>;
    corrections?: Array<{ original?: string; corrected_sentence?: string; explanation?: string }>;
  },
): ImprovedHighlight[];
export function detectUsedHighlights(retryTranscript: string, highlights: Array<{ substring: string; label?: string }>): UsedHighlightReport[];
export function isShortOrOffTopicTranscript(transcript: string, offTopic?: boolean): boolean;
export function weekStructure(weekNumber?: number | null): StructureKind | null;
