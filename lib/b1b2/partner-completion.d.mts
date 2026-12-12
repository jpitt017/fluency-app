import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from 'groq-sdk/resources/chat/completions';
export function requestPartnerCompletion(create: (params: ChatCompletionCreateParamsNonStreaming) => PromiseLike<ChatCompletion>, params: ChatCompletionCreateParamsNonStreaming): Promise<ChatCompletion>;
export const PARTNER_MODEL: string;
export const PARTNER_FALLBACK_MODEL: string;
export function requestPartnerWithFallback(create: (params: ChatCompletionCreateParamsNonStreaming) => PromiseLike<ChatCompletion>, params: ChatCompletionCreateParamsNonStreaming): Promise<{ completion: ChatCompletion; fallbackUsed: boolean }>;
