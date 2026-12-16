export type Part3ReplyMessage = { role: 'user' | 'assistant'; content: string };
export type Part3ReplySource = 'model' | 'model-retry' | 'fallback' | 'rule';
export const PART3_REPLY_SOURCES: readonly Part3ReplySource[];
export function fitPartnerReply(text: unknown, week: number, options?: { keepQuestion?: boolean }): string;
export function part3TurnContext(input?: {
  messages?: Part3ReplyMessage[];
  learnerTurn?: string;
  options?: string[];
  decisionTask?: string;
}): string;
export function composePart3PartnerReply(input: {
  complete: (systemContent: string, history: Part3ReplyMessage[]) => Promise<{ text: string; fallbackUsed?: boolean }>;
  systemPrompt: string;
  learnerTurn: string;
  messages?: Part3ReplyMessage[];
  options?: string[];
  decisionTask?: string;
  scenario?: string;
  week: number;
  countsAsEnglish?: boolean;
}): Promise<{
  reply: string;
  source: Part3ReplySource;
  modelCalls: number;
  partnerFallbackUsed: boolean;
  rejected: string[];
}>;
export function partnerReplyLogLabel(model: string, source: string | null): string;
