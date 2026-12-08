export function normalizeErrorPage(pathname: unknown): '/' | '/dashboard' | '/labs' | '/review' | '/teacher' | '/week/[n]' | '/other';
export const ERROR_ACTIONS: readonly string[];
export const ERROR_KINDS: readonly string[];
export function isErrorAction(value: unknown): boolean;
export function isErrorKind(value: unknown): boolean;
