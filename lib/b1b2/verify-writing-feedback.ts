import type Groq from 'groq-sdk';
import { validateWritingFeedback, type WritingFeedback } from './feedback-schema';
import { editKey, verifySelectedEdits, type VerifiableEdit } from './edit-verifier.mjs';

/** Production passes the Groq SDK; the task-39 eval passes a provider adapter
 * behind the same `chat.completions.create` shape. */
type CorrectionClient = Pick<Groq, 'chat'>;

/** Verify the entire kept set, not just the three teaching points. */
export async function verifiedWritingFeedback(groq: CorrectionClient, raw: unknown, text: string, options: Parameters<typeof validateWritingFeedback>[2]) {
  let selected: VerifiableEdit[] = [];
  validateWritingFeedback(raw, text, { ...options, onSelectedEdits: edits => { selected = edits; } });
  const verification = await verifySelectedEdits((params, requestOptions) => groq.chat.completions.create(params, requestOptions), text, selected);
  const approvedEditKeys = new Set(verification.accepted.map(editKey));
  const validated: WritingFeedback = validateWritingFeedback(raw, text, { ...options, approvedEditKeys });
  return { validated, verification };
}
