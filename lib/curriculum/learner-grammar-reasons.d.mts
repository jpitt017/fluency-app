export const LEARNER_GRAMMAR_REASONS: Readonly<Record<string, string>>;

export function learnerGrammarReason(item: { id: string; reason?: string | null } | null | undefined): string | null;

export function learnerGrammarPraise(item: { id: string; rule?: string | null; reason?: string | null } | null | undefined, answer: string | string[]): string | null;

export function practisedForm(rule: string | null | undefined): string | null;
