'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { teacherDateTime } from '@/lib/b1b2/teacher-date.mjs';
import Part3Recordings from './Part3Recordings';
import type { Part3Recording } from '@/lib/b1b2/teacher-part3.mjs';
import {
  FEEDBACK_ERROR_CATEGORIES,
  FEEDBACK_ERROR_CATEGORY_LABELS,
  MAX_FEEDBACK_COMMENT,
  MAX_FEEDBACK_MISTAKES,
} from '@/lib/b1b2/teacher-feedback.mjs';

export type FeedbackTargetItem = {
  targetType: 'writing' | 'take' | 'attempt' | 'part3';
  id: string;
  learnerName: string;
  title: string;
  preview: string;
  createdAt: string;
  corrections: {
    original: string;
    corrected: string;
    category: string;
    explanation: string | null;
  }[];
  reviewState: 'not_reviewed' | 'reviewed';
  feedback: { comment: string; teacherName: string; createdAt: string } | null;
  recordings?: Part3Recording[];
};

/**
 * The teacher's queue: newest work first, with what to do about each piece.
 *
 * A comment is one box of text (the database caps it at 500 characters and so
 * does this count) plus, optionally, up to two of the AI's stored corrections
 * ticked as review-worthy. Those ticks become Review cards for that learner, so
 * they are picked from the corrections already on the work — never typed free
 * here, because a card is what the learner will practise.
 */
export default function TeacherFeedbackComposer({
  items,
  supported,
  loadError,
}: {
  items: FeedbackTargetItem[];
  supported: boolean;
  loadError: string | null;
}) {
  const [filter, setFilter] = useState<'all' | 'not_reviewed' | 'reviewed'>('not_reviewed');
  const visible = useMemo(
    () => items.filter((item) => filter === 'all' || item.reviewState === filter),
    [items, filter],
  );
  const notReviewed = items.filter((item) => item.reviewState === 'not_reviewed').length;

  return (
    <section className="space-y-4" data-testid="teacher-feedback-queue">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-stone-900">Learner work</h2>
          <p className="mt-1 text-sm text-stone-600">
            Writing and speaking from your learners, newest first. Leave a short comment; tick up to{' '}
            {MAX_FEEDBACK_MISTAKES} review-worthy mistakes to turn them into Review cards.
          </p>
        </div>
        <div role="group" aria-label="Filter by review state" className="flex gap-1">
          {([
            ['not_reviewed', `Not reviewed (${notReviewed})`],
            ['reviewed', `Reviewed (${items.length - notReviewed})`],
            ['all', 'All'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              aria-pressed={filter === value}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                filter === value ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-stone-300 bg-white text-stone-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!supported && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="teacher-feedback-unsupported">
          Comments cannot be saved yet: this database has not had the teacher-feedback migration applied. The learner&apos;s work is
          still listed here.
        </p>
      )}
      {loadError && (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          Part of the queue could not be loaded: {loadError}
        </p>
      )}
      {visible.length === 0 && (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-500">
          {filter === 'not_reviewed' ? 'Nothing new to review.' : 'No work to show here yet.'}
        </p>
      )}

      <div className="space-y-4">
        {visible.map((item) => (
          <FeedbackRow
            key={`${item.targetType}:${item.id}`}
            item={item}
            supported={supported}
          />
        ))}
      </div>
    </section>
  );
}

function FeedbackRow({ item, supported }: { item: FeedbackTargetItem; supported: boolean }) {
  const router = useRouter();
  const [comment, setComment] = useState('');
  const [ticked, setTicked] = useState<Record<number, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  const remaining = MAX_FEEDBACK_COMMENT - comment.trim().length;
  const tooLong = remaining < 0;
  const selected = item.corrections.filter((_, index) => ticked[index]);

  async function submit() {
    if (!comment.trim()) {
      setFailed(true);
      setMessage('Write a comment first.');
      return;
    }
    if (tooLong) {
      setFailed(true);
      setMessage(`A comment can be up to ${MAX_FEEDBACK_COMMENT} characters.`);
      return;
    }
    setSaving(true);
    setFailed(false);
    setMessage('');
    try {
      const response = await fetch('/api/teacher/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          targetType: item.targetType,
          targetId: item.id,
          comment,
          mistakes: selected.map((correction) => ({
            original: correction.original,
            corrected: correction.corrected,
            category: correction.category,
            ...(correction.explanation ? { explanation: correction.explanation } : {}),
          })),
        }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setFailed(true);
        setMessage(payload?.error ?? 'Could not save the comment.');
        return;
      }
      setComment('');
      setTicked({});
      setMessage('Saved. Your learner can see this now.');
      router.refresh();
    } catch {
      setFailed(true);
      setMessage('Could not reach the server. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5" data-testid="teacher-feedback-item">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-indigo-700">
            {item.learnerName} · {item.title}
          </p>
          <p className="text-[11px] text-stone-500">{teacherDateTime(item.createdAt)}</p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            item.reviewState === 'reviewed' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'
          }`}
        >
          {item.reviewState === 'reviewed' ? 'Reviewed' : 'Not reviewed'}
        </span>
      </div>

      <Part3Recordings recordings={item.recordings ?? []} />

      {item.preview && (
        <p className="max-h-40 overflow-y-auto whitespace-pre-line rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-700">
          {item.preview}
        </p>
      )}

      {item.feedback && (
        <div className="rounded-xl border-l-4 border-emerald-400 bg-emerald-50/50 p-3 text-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">
            Last comment · {teacherDateTime(item.feedback.createdAt)}
          </p>
          <p className="mt-1 whitespace-pre-line leading-6 text-stone-800">{item.feedback.comment}</p>
        </div>
      )}

      {supported && (
        <div className="space-y-2">
          <label className="block text-sm font-semibold text-stone-800">
            Comment
            <textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              rows={3}
              maxLength={MAX_FEEDBACK_COMMENT + 50}
              className="mt-1 w-full rounded-xl border border-stone-300 p-3 text-sm font-normal"
              placeholder="What was good, and the one thing to fix next time."
              aria-describedby={`comment-count-${item.id}`}
            />
          </label>
          <p
            id={`comment-count-${item.id}`}
            className={`text-xs ${tooLong ? 'font-semibold text-red-700' : 'text-stone-500'}`}
          >
            {comment.trim().length} / {MAX_FEEDBACK_COMMENT} characters
          </p>

          {item.corrections.length > 0 && (
            <fieldset className="rounded-xl border border-stone-200 p-3">
              <legend className="px-1 text-xs font-bold uppercase tracking-wide text-stone-600">
                Review-worthy mistakes (up to {MAX_FEEDBACK_MISTAKES})
              </legend>
              <div className="space-y-2">
                {item.corrections.map((correction, index) => {
                  const on = Boolean(ticked[index]);
                  const disable = !on && selected.length >= MAX_FEEDBACK_MISTAKES;
                  return (
                    <label
                      key={`${correction.original}-${index}`}
                      className={`flex items-start gap-2 text-xs ${disable ? 'opacity-50' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={disable}
                        onChange={(event) => setTicked((prev) => ({ ...prev, [index]: event.target.checked }))}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-mono text-red-700 line-through">{correction.original}</span>
                        {' → '}
                        <span className="font-mono text-emerald-800">{correction.corrected}</span>
                        <span className="ml-1 text-stone-500">
                          ({FEEDBACK_ERROR_CATEGORY_LABELS[correction.category as keyof typeof FEEDBACK_ERROR_CATEGORY_LABELS]
                            ?? FEEDBACK_ERROR_CATEGORY_LABELS.other})
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-stone-500">
                Ticked mistakes become fix-the-sentence Review cards for this learner. Categories: {FEEDBACK_ERROR_CATEGORIES.length} types.
              </p>
            </fieldset>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void submit()}
              disabled={saving}
              className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {saving ? 'Saving…' : item.feedback ? 'Comment again' : 'Send comment'}
            </button>
            {message && (
              <span role="status" className={`text-xs ${failed ? 'text-red-700' : 'text-emerald-800'}`}>
                {message}
              </span>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
