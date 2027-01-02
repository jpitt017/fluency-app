import type Groq from 'groq-sdk';
import { validateWritingFeedback, writingEditKey, type RefusedWritingEdit, type WritingEditTrace, type WritingFeedback } from './feedback-schema';
import { verifySelectedEdits, type VerifiableEdit } from './edit-verifier.mjs';
import { consistentWritingLanguageScore } from './writing-language-score.mjs';

/** Production passes the Groq SDK; the task-39 eval passes a provider adapter
 * behind the same `chat.completions.create` shape. */
type CorrectionClient = Pick<Groq, 'chat'>;
type PlacedEdit = VerifiableEdit & { at?: number; end?: number; trusted?: boolean };

/**
 * Verify the entire kept set, not just the three teaching points.
 *
 * Task 44 · 1: a refusal removes one edit, never its sentence. The verifier
 * reads each edit inside the sentence with all the other fixes applied, so one
 * bad edit can make its good neighbours look wrong. A refused edit whose
 * neighbour was also refused is therefore read once more with only the
 * approved edits beside it.
 *
 * `proposalsComplete`: every AI check before this one finished. Only then can
 * the Language mark go up (see writing-language-score.mjs).
 */
export async function verifiedWritingFeedback(groq: CorrectionClient, raw: unknown, text: string, options: Parameters<typeof validateWritingFeedback>[2], { proposalsComplete = false }: { proposalsComplete?: boolean } = {}) {
  let selected: PlacedEdit[] = [];
  let trace: WritingEditTrace = [];
  let refusedByRules: RefusedWritingEdit[] = [];
  validateWritingFeedback(raw, text, { ...options, onSelectedEdits: edits => { selected = edits.map((edit) => ({ ...edit, channel: 'writing' as const })); }, onEditTrace: rows => { trace = rows; }, onRefusedEdits: items => { refusedByRules = items; } });
  const create: Parameters<typeof verifySelectedEdits>[0] = (params, requestOptions) => groq.chat.completions.create(params, requestOptions);
  // A certain spelling fix or a capital letter needs no opinion.
  const certain = selected.filter((item) => item.trusted);
  const open = selected.filter((item) => !item.trusted);
  const first = await verifySelectedEdits(create, text, open, selected, undefined, { weekNumber: options?.weekNumber });
  const accepted: PlacedEdit[] = [...first.accepted];
  // Task 49: "the words are wrong, but so is this fix" is a possible mistake;
  // "the words were right" is not. A later answer replaces the first one.
  const doubted = new Map<PlacedEdit, boolean>();
  const doubt = (items: PlacedEdit[], decisions: { id: number; verdict: string }[] | undefined) => items.forEach((item, id) => {
    const verdict = decisions?.find((entry) => entry.id === id)?.verdict;
    doubted.set(item, verdict !== 'accepted' && verdict !== 'original_correct' && verdict !== 'owner_approved_override');
  });
  doubt(open, first.decisions);
  const verification = { ...first, accepted: [...certain, ...accepted] };
  const sentenceStart = (item: PlacedEdit) => {
    const at = item.at ?? text.indexOf(item.original);
    return Math.max(...['.', '!', '?', '\n'].map((mark) => text.lastIndexOf(mark, Math.max(0, at - 1))));
  };
  const refused = first.failed ? [] : open.filter((item) => !accepted.includes(item));
  let secondFailed = false;
  const again = refused.filter((item) => refused.some((other) => other !== item && sentenceStart(other) === sentenceStart(item)));
  if (again.length) {
    // One at a time beside the approved edits, so two refused edits in one
    // sentence do not hide each other a second time.
    for (const round of [again.filter((item, index) => again.findIndex((other) => sentenceStart(other) === sentenceStart(item)) === index),
      again.filter((item, index) => again.findIndex((other) => sentenceStart(other) === sentenceStart(item)) !== index)]) {
      if (!round.length) continue;
      const second = await verifySelectedEdits(create, text, round, [...verification.accepted, ...round], undefined, { weekNumber: options?.weekNumber });
      verification.promptTokens += second.promptTokens;
      verification.completionTokens += second.completionTokens;
      secondFailed ||= Boolean(second.failed);
      // An unavailable verifier cannot overturn its own first answer.
      if (!second.failed) doubt(round, second.decisions);
      if (!second.failed) verification.accepted = [...verification.accepted, ...second.accepted];
    }
  }
  const approved = new Set(verification.accepted.map((item: PlacedEdit) => writingEditKey(item)));
  const validated: WritingFeedback = validateWritingFeedback(raw, text, { ...options, approvedEditKeys: approved });
  // Task 48a: a refused suggestion (an optional comma, a change without a rule)
  // is not a mistake, so a draft with nothing to correct keeps its Better text,
  // unchanged. Not when a known false friend got a wrong fix, or when the
  // verifier could not be reached: then something may still be wrong.
  const knownErrorLeft = trace.some((row) => row.dropped.false_friend_wrong_fix) || (verification.failed && approved.size < selected.length);
  if (!validated.correctedAvailable && !validated.allCorrections?.length && !knownErrorLeft && text.trim()) {
    validated.correctedAvailable = true;
    validated.corrected = text.trim();
  }
  // The learner's words are never called correct while a doubt is open.
  const openDoubt = selected.some((item) => !approved.has(writingEditKey(item)) && doubted.get(item));
  validated.possibleMistake = !validated.allCorrections?.length && (validated.possibleMistake || knownErrorLeft || openDoubt);
  // The AI marked the text before its corrections were checked.
  const everyCheckFinished = proposalsComplete && !verification.failed && !secondFailed;
  const { language, ...others } = validated.areas;
  language.score = consistentWritingLanguageScore(language.score, {
    text,
    wordCount: validated.wordCount,
    everyCheckFinished,
    shown: selected.filter((item) => approved.has(writingEditKey(item))),
    doubted: selected.filter((item) => !approved.has(writingEditKey(item)) && doubted.get(item)),
    refused: refusedByRules,
    possibleMistake: validated.possibleMistake,
    knownErrorLeft,
    // The app's own limit: no mark is more than 2 above the lowest one.
    highest: Math.min(5, ...Object.values(others).map(({ score }) => (score ?? 5) + 2)),
  });
  // Counts and reasons only: which sentence kept what, never what it says.
  const verifierDropped = selected.length - approved.size;
  console.info('[writing-edits]', JSON.stringify({ kept: approved.size, verifierDropped, sentences: trace }));
  return { validated, verification, trace, everyCheckFinished };
}
