/**
 * Shared speech-to-text helpers.
 *
 * Verbatim settings live in `verbatim-transcription.mjs` (task 30): the
 * transcription keeps the learner's grammar and vocabulary errors exactly as
 * spoken — it is evidence, never a corrected version — and returns word and
 * segment timing so pronunciation flags can use word-level confidence.
 * `docs/SPEAKING_TRANSCRIPTION.md` documents the provider settings.
 */
import 'server-only';
import { sanitizeLearnerText } from '@/lib/b1b2/prompt-guard';
import { AI_TIME_LIMITS, createGroqClient } from './groq-client';
import { TRANSCRIPTION_SETTINGS, isUnusableTranscript } from './verbatim-transcription.mjs';
import { transcribeLearnerAudio } from './learner-transcription.mjs';
import { logTranscriptionBackup } from './observability';

export { TRANSCRIPTION_SETTINGS };

/** Shared by speaking transcription and issue reporting: verbatim text. */
export async function transcribeAudio(audio: File): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('Speech service is not configured.');
  // One shared provider path for every recording (TRANSCRIPTION_PROVIDER, task 47).
  const result = (await transcribeLearnerAudio({ groq: createGroqClient({ apiKey, totalMs: AI_TIME_LIMITS.transcriptionMs }), file: audio })) as {
    text?: string;
  };
  await logTranscriptionBackup(null, result);
  const text = sanitizeLearnerText(result.text ?? '', 4000).text;
  // B2: silent/very-short clips and prompt echoes are not learner speech.
  if (isUnusableTranscript(text)) return '';
  return text;
}
