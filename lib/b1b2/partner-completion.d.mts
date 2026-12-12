import type { ChatCompletion, ChatCompletionCreateParamsNonStreaming } from 'groq-sdk/resources/chat/completions';
export function requestPartnerCompletion(create: (params: ChatCompletionCreateParamsNonStreaming) => PromiseLike<ChatCompletion>, params: ChatCompletionCreateParamsNonStreaming): Promise<ChatCompletion>;
