export type PartnerMessage = { role?: string; content?: string };
export function isLikelyNonEnglishTurn(value: unknown): boolean;
export function agreementReply(options?: {
  transcript?: string;
  messages?: PartnerMessage[];
  options?: string[];
  decisionTask?: string;
}): string | null;
export function recastPartnerReply(options?: { transcript?: string; options?: string[] }): string | null;
export function isAgreementSummary(value: unknown): boolean;
