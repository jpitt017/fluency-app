import type Groq from 'groq-sdk';
import type { VerboseTranscriptionResult } from './verbatim-transcription.mjs';

export type TranscriptionProvider = 'whisper' | 'gemini';
export type TranscriptionFallbackReason =
  | 'no_key' | 'gemini_error' | 'timeout' | 'empty' | 'bare_tag' | 'finish_reason' | 'too_short';
export type LearnerTranscription = VerboseTranscriptionResult & {
  text: string;
  provider: TranscriptionProvider;
  fallbackReason: TranscriptionFallbackReason | null;
  timings: { whisperMs: number | null; geminiMs: number | null; totalMs: number };
};
export declare const TRANSCRIPTION_PROVIDERS: ReadonlyArray<TranscriptionProvider>;
export declare const GEMINI_BUDGET_MS: number;
export declare const GEMINI_BUDGET_UNKNOWN_LENGTH_MS: number;
export declare const MIN_WORD_SHARE: number;
export declare const MIN_WORDS_FOR_SHARE_CHECK: number;
export declare const FALLBACK_REASONS: ReadonlyArray<TranscriptionFallbackReason>;
export declare function transcriptionProvider(env?: Record<string, string | undefined>): TranscriptionProvider;
export declare function geminiBudgetMs(seconds: number | null | undefined): number;
export declare function transcriptWords(text: string | null | undefined): string[];
export declare function mapWordConfidences(
  geminiText: string,
  whisperWords: Array<{ word: string; start?: number; end?: number; probability?: number }> | null | undefined,
): Array<{ word: string; start?: number; end?: number; probability?: number }>;
export declare function geminiFallbackReason(
  gemini: { text?: string; finishReason?: string | null } | null,
  whisperText: string,
): TranscriptionFallbackReason | null;
export declare function transcribeLearnerAudio(params: {
  groq: Groq;
  file: File | Blob;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  log?: (entry: Record<string, unknown>) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}): Promise<LearnerTranscription>;
