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
};
export declare const MAX_HARD_WORDS: 3;
export declare const LOW_CONFIDENCE: number;
export declare function flagHardWords(params: {
  result?: unknown;
  transcript: string;
  keyPhrases?: string[];
  excludeWords?: Iterable<string>;
  ipaLookup: (word: string) => string | null;
  max?: number;
}): HardWordFlag[];
