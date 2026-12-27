export type PronunciationKeyPhraseContent = {
  phrase: string;
  ipa: string;
  stress?: string;
  weakForms?: string;
  tip?: string;
};
export type PronunciationWeekContent = {
  week: number;
  focus: string;
  focusKey: string;
  tip: string;
  model: string;
  modelStress: string;
  modelAudioUrl: string | null;
  /** Two linked words of the model sentence, e.g. "used_to". */
  linking: string;
  keyPhrases: PronunciationKeyPhraseContent[];
};
export type KeyPhraseNote = {
  phrase: string;
  ipa: string;
  stress?: string;
  weakForms?: string;
  tip?: string;
};
export declare const PRONUNCIATION_FOCUS_KEYS: ReadonlyArray<string>;
export declare function pronunciationWeek(weekNumber: number): PronunciationWeekContent | null;
export declare function pronunciationFocusForWeek(weekNumber: number): { focus: string; keyPhrases: string[] } | null;
export declare function ipaForWord(word: string, text?: string): string | null;
export declare function keyPhrasesForWeek(weekNumber: number): string[];
export declare function resolveKeyPhraseNotes(
  weekNumber: number,
  unclearPhrases: string[],
  sayItEntries?: Array<{ written: string; said?: string; tip?: string }>,
): KeyPhraseNote[];
