/**
 * Task 50: a learner's final text from the real speaking or writing feedback
 * code, with the model's suggestions given by the test and no AI call. The
 * second opinion says yes to everything (`approve`) or calls every original
 * correct, so a guard must do its own work.
 */
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';

export async function feedbackFor(skill, text, corrections, { week = 2, approve = true } = {}) {
  const reply = (content) => ({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  let asked = false;
  const groq = { chat: { completions: { create: async ({ messages }) => {
    if (/^You are an independent English correction verifier/.test(messages[0].content)) {
      const { edits } = JSON.parse(messages[1].content.slice(messages[1].content.indexOf('\n') + 1));
      return reply({ edits: edits.map(({ id }) => ({ id, original_correct: approve ? 'no' : 'yes', corrected_correct: 'yes', same_meaning: 'yes' })) });
    }
    const first = !asked;
    asked = true;
    return reply({ corrections: first ? corrections : [] });
  } } } };
  if (skill === 'speaking') {
    const { validated } = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: text, prompt: '', targetPhrase: '', weekNumber: week, weekGrammar: null });
    return validated.wordsToBetter?.text ?? (validated.cleanedTranscript || text);
  }
  const { validated } = await verifiedWritingFeedback(groq, { corrections }, text, { weekNumber: week, wordRange: null, targetGrammar: '', prompt: '', weekGrammarCandidates: [], targetWords: [] });
  return validated.correctedAvailable ? validated.corrected : text;
}
