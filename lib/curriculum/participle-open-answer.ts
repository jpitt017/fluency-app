import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { answersEquivalent } from '../b1b2/contractions.mjs';
import { participleErrorFeedback, provenMistakeFeedback } from './fix-feedback.mjs';
import { LEARNER_MESSAGES } from './learner-messages.mjs';
import { openAnswerNotice, type OpenAnswerNotice } from './open-answer.mjs';
import { checkOpenAnswer } from './open-answer-check';
import { markParticipleAnswer, participleExampleShapes, participleTense, type ParticipleMark } from './participle-practice.mjs';
import { acceptedParticipleForms, type participleFor } from './past-participles.mjs';

type ParticipleEntry = NonNullable<ReturnType<typeof participleFor>>;

export type ParticipleAnswer =
  | { mark: ParticipleMark; headers?: Record<string, string> }
  | { notice: OpenAnswerNotice; headers?: Record<string, string> }
  | { response: Response };

/**
 * Mark a participle "Fix the sentence" answer. An authored repair is right and
 * a proven mistake is wrong, with no AI; the shared check decides the rest.
 * Without a signed-in learner there is no AI allowance, so that answer is
 * unchecked: one correct answer, no cross and no try used.
 */
export async function markParticipleFix({
  client, entry, answer, attempt, again,
}: {
  client: SupabaseClient | null;
  entry: ParticipleEntry;
  answer: string;
  attempt: number;
  /** The learner already got "This is correct English, but…" for this item. */
  again: boolean;
}): Promise<ParticipleAnswer> {
  const mark = markParticipleAnswer(entry, 'fix', answer, attempt);
  const prompt = participleExampleShapes(entry).fix;
  if (
    mark.correct
    || answersEquivalent(answer, prompt)
    || participleErrorFeedback({ verb: entry.base, tense: participleTense(entry), attempt: answer, corrected: entry.example })
    || provenMistakeFeedback(prompt, entry.example, answer)
  ) return { mark };

  const correctSentence = entry.example;
  if (!client) return { notice: openAnswerNotice('unchecked', { answer, correctSentence }) };

  const forms: string[] = acceptedParticipleForms(entry);
  const checked = await checkOpenAnswer({
    client,
    endpoint: '/api/participle/mark',
    original: prompt,
    reference: entry.example,
    answer,
    exercise: { task: 'fix', practises: `the past participle of "${entry.base}": ${forms.join(' or ')}` },
  });
  const { headers } = checked;
  if (checked.outcome === 'wait') return { response: checked.response };
  if (checked.outcome === 'unchecked') return { notice: openAnswerNotice('unchecked', { answer, correctSentence }), headers };
  if (checked.outcome === 'wrong') return { mark: mark.final ? { ...mark, reason: checked.reason } : mark, headers };

  const words: string[] = answer.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  const usesParticiple = forms.some((form) => words.includes(form.toLowerCase()));
  if (checked.outcome === 'right' && usesParticiple) {
    // Right in other words: keep the verb forms, and never show our sentence as theirs.
    return { mark: { ...markParticipleAnswer(entry, 'fix', entry.example, attempt), correctAnswer: null, correctSentence: null }, headers };
  }
  const message = usesParticiple ? LEARNER_MESSAGES.otherMeaning : LEARNER_MESSAGES.otherParticiple;
  return {
    notice: openAnswerNotice('other', { answer, message, done: again, correctSentence, hint: markParticipleAnswer(entry, 'fix', '', 1).hint }),
    headers,
  };
}
