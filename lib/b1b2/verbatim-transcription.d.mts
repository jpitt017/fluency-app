export type VerbatimWordConfidence = {
  word: string;
  start: number;
  end: number;
  confidence: number | null;
};
export type VerboseTranscriptionResult = {
  text?: string;
  duration?: number;
  words?: Array<{ word?: string; start?: number; end?: number; probability?: number }>;
  segments?: Array<{ start?: number; end?: number; avg_logprob?: number }>;
};
export declare const VERBATIM_PROMPT: string;
export declare const TRANSCRIPTION_SETTINGS: Readonly<{
  model: string;
  language: string;
  prompt: string;
  response_format: 'verbose_json';
  timestamp_granularities: ReadonlyArray<'word' | 'segment'>;
  temperature: number;
}>;
import type Groq from 'groq-sdk';
export declare function transcribeVerbatim(groq: Groq, file: File | Blob): Promise<unknown>;
export declare function stripLeadingCountdown(text: string | null | undefined): string;
export declare function verbatimText(result: VerboseTranscriptionResult | null | undefined): string;
export declare function wordConfidences(result: VerboseTranscriptionResult | null | undefined): VerbatimWordConfidence[];
export declare const NEVER_FLAG_WORDS: ReadonlySet<string>;
export declare function isPromptEchoTranscript(text: string | null | undefined, prompt?: string): { echo: boolean; reason: string | null };
export declare function isUnusableTranscript(text: string | null | undefined, prompt?: string): boolean;
