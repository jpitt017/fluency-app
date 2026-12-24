export type HardWordFlag = {
  word: string;
  sentence?: string;
  ipa: string;
  audioUrl: string | null;
  reason: 'confidence' | 'keyPhrase';
  phrase?: string;
};
export type PronunciationKeyPhrase = {
  phrase: string;
  ipa: string;
  stress?: string;
  weakForms?: string;
  tip?: string;
};
export type PronunciationFeedback = {
  hardWords: HardWordFlag[];
  keyPhrases: PronunciationKeyPhrase[];
  /** Words the transcript may have misheard: saved for try 2, never shown. */
  unclearWords?: string[];
};
export declare function unclearWords(params: {
  result?: unknown;
  transcript: string;
  excludeWords?: Iterable<string>;
}): string[];
export declare const MAX_HARD_WORDS: 3;
export declare const LOW_CONFIDENCE: number;
export declare function flagHardWords(params: {
  result?: unknown;
  transcript: string;
  keyPhrases?: string[];
  excludeWords?: Iterable<string>;
  ipaLookup: (word: string, text?: string) => string | null;
  /** The unclear words of try 1; without them nothing is flagged. */
  firstTryUnclear?: Iterable<string>;
  max?: number;
}): HardWordFlag[];
