/**
 * Task 49 (4.3): one row in the AI request log each time Whisper's transcript
 * was used because Gemini's could not be. It holds the provider and the reason,
 * never the transcript. The Teacher Console counts these rows.
 */
export const TRANSCRIPTION_BACKUP_ENDPOINT = '/internal/transcription-backup';
const PREFIX = 'backup:';

/** The log row for one transcription, or null when no backup was used. */
export function transcriptionBackupLog(result) {
  if (result?.provider !== 'whisper' || !result.fallbackReason) return null;
  return {
    endpoint: TRANSCRIPTION_BACKUP_ENDPOINT,
    model: 'whisper-large-v3-turbo',
    statusCode: 200,
    latencyMs: result.timings?.totalMs ?? 0,
    errorMessage: `${PREFIX}${result.fallbackReason}`,
  };
}

const REASONS = {
  no_key: 'no Google key',
  gemini_error: 'Google error',
  timeout: 'too slow',
  empty: 'empty transcript',
  bare_tag: 'no speech in the transcript',
  finish_reason: 'transcript not finished',
  too_short: 'transcript too short',
};

/** "3 (too slow: 2, Google error: 1)" */
export function transcriptionBackupSummary(rows) {
  const counts = new Map();
  for (const row of rows ?? []) {
    const code = String(row?.error_message ?? '').replace(PREFIX, '');
    const reason = REASONS[code] ?? 'other';
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  if (!total) return '0';
  const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `${reason}: ${count}`);
  return `${total} (${parts.join(', ')})`;
}
