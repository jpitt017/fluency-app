export type PartnerMessage = { role: 'user' | 'assistant'; content: string };
export declare function partnerTurnNumber(messages?: PartnerMessage[]): number;
export declare function learnerProposed(text: unknown): boolean;
export declare function proposalCount(messages?: PartnerMessage[]): number;
export declare function regulatePartnerReply(options: {
  reply: string;
  messages?: PartnerMessage[];
  learnerTurn?: string;
  options?: string[];
  scenario?: string;
  decisionTask?: string | boolean;
  allowFallback?: boolean;
  closing?: 'question' | 'finish';
}): string;
export declare const FINISH_PROMPT: string;
export declare function splitSentences(text: unknown): string[];
export declare function agreedOptions(input?: {
  messages?: Array<{ role: string; content: string }>;
  options?: string[];
  includeLearnerProposals?: boolean;
}): string[];
export declare function decisionChangeReply(options: {
  transcript?: string;
  messages?: PartnerMessage[];
  options?: string[];
}): string | null;
