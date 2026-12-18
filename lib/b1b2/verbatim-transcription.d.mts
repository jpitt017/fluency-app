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
export declare const GEMINI_TRANSCRIPTION_MODEL: string;
export declare const GEMINI_VERBATIM_INSTRUCTION: string;
export declare const GEMINI_VERBATIM_USER: string;
export declare const GEMINI_TRANSCRIPTION_SETTINGS: Readonly<{ model: string; temperature: number; thinkingLevel: string }>;
export declare function geminiMimeType(file: { type?: string; name?: string } | null | undefined): string;
export declare function geminiTranscriptionBody(params: { audioBase64: string; mimeType: string }): Record<string, unknown>;
export declare function transcribeGemini(params: {
  apiKey?: string;
  file: File | Blob;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<{ text: string; finishReason: string | null; usage: { inputTokens: number; outputTokens: number; thoughtTokens: number } }>;
export declare function isBareTag(text: string | null | undefined): boolean;
export declare function normaliseGeminiTranscript(text: string | null | undefined): string;
