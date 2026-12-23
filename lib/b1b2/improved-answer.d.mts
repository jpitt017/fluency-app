export type ImprovedAnswerProblem = 'broken_sentence' | 'lost_linker' | 'repeated_linker' | 'lost_interaction';
export const IMPROVED_ANSWER_RULES: string;
export function britishWords(text: string): string;
export function improvedAnswerProblems(improved: string, transcript: string, options?: { interactive?: boolean }): ImprovedAnswerProblem[];
export function improvedAnswerRetryPrompt(problems: string[], options?: { interactive?: boolean }): string;
