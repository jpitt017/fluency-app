export type TranscriptionOutcome = {
  provider?: string;
  fallbackReason?: string | null;
  timings?: { totalMs?: number };
  text?: string;
};
export const TRANSCRIPTION_BACKUP_ENDPOINT: string;
export function transcriptionBackupLog(result: TranscriptionOutcome | null | undefined): {
  endpoint: string;
  model: string;
  statusCode: number;
  latencyMs: number;
  errorMessage: string;
} | null;
export function transcriptionBackupSummary(rows: readonly { error_message?: string | null }[] | null | undefined): string;
