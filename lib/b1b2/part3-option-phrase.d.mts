export const OPTION_VERB_GERUNDS: Readonly<Record<string, string>>;
export function optionPhrase(option: unknown): string;
export function knownOptionPhrase(option: unknown, source?: { ownWords?: boolean }): string;
export function inventedOptionForms(text: unknown, options?: string[]): { found: string; option: string }[];
export function repairInventedOptionForms(text: unknown, options?: string[]): string;
export function decisionChoiceCount(decisionTask: string | null | undefined): 1 | 2;
