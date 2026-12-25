'use client';

import type { OpenAnswerNotice } from '@/lib/curriculum/open-answer.mjs';

/**
 * What the learner sees when an answer has no mark: nobody could check it, or
 * it is good English that does not do this exercise. It is never red, has no
 * cross and does not say how many tries are left, because it is not a mistake
 * and it did not use a try.
 */
export default function OpenAnswerPanel({ notice, optional = true }: {
  notice: OpenAnswerNotice;
  /** Say that the learner can go on. */
  optional?: boolean;
}) {
  return (
    <div data-testid="open-answer-notice" data-notice={notice.verdict} className="space-y-1 rounded-control border border-line-strong bg-white p-3 text-body text-ink">
      <p className="font-semibold">{notice.message}</p>
      <p>You wrote: {notice.answer}</p>
      {notice.correctSentence && (
        <>
          <p><span className="font-semibold">One correct answer: </span>{notice.correctSentence}</p>
          <p>Your answer can be different and still be correct.</p>
        </>
      )}
      {notice.hint && <p>{notice.hint}</p>}
      <p className="text-small text-ink-soft">
        {notice.done && optional
          ? 'You can change your answer and check it again, or go on.'
          : 'Change your answer and check it again. This did not use a try.'}
      </p>
    </div>
  );
}
