import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from 'groq-sdk/resources/chat/completions';
export type VerifiableEdit = { original: string; corrected_sentence: string; channel?: 'writing'; contextual?: boolean };
export function editKey(item: VerifiableEdit): string;
export function verifySelectedEdits<T extends VerifiableEdit>(create: (params: ChatCompletionCreateParamsNonStreaming, options?: { maxRetries: number }) => PromiseLike<ChatCompletion>, source: string, edits: T[], combinedEdits?: VerifiableEdit[], verifierModel?: string): Promise<{ accepted: T[]; counts: Record<string, number>; decisions: Array<{ id: number; verdict: string }>; failed: boolean; unverified?: boolean; attempts?: number; promptTokens: number; completionTokens: number }>;
