export function languageRules(week: number): string;
export function sentencesWithinLimit(reply: string, limit?: number): boolean;
export function safeChatReply(
  reply: string | undefined | null,
  week: number,
  context?: {
    learnerTurn?: string;
    history?: Array<{ role?: string; content?: string }>;
    options?: string[];
    helpfulFallback?: (args: { learnerTurn?: string; options?: string[]; history?: Array<{ role?: string; content?: string }> }) => string;
  },
): string;
