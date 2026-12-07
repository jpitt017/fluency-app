'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import {
  teacherFeedbackHeading,
} from '@/lib/b1b2/teacher-feedback.mjs';

export type TeacherFeedbackCardItem = {
  id: string;
  comment: string;
  teacherName: string;
  age: string;
};

/**
 * "Teacher feedback from James", on the piece of work it is about.
 *
 * The learner's read marker is advanced from here rather than from the server
 * render: a comment counts as read when the learner has actually been shown it,
 * and a page render that never reaches their screen should not clear the badge.
 * The marker is one timestamp on their own profile (RPC `mark_teacher_feedback_seen`),
 * so this cannot mark anything as read on a schema that predates 0101.
 */
export default function TeacherFeedbackCard({
  items,
  markSeen = true,
  testId = 'teacher-feedback',
}: {
  items: TeacherFeedbackCardItem[];
  markSeen?: boolean;
  testId?: string;
}) {
  const router = useRouter();
  const marked = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!markSeen || marked.current || items.length === 0) return;
    marked.current = true;
    const client = createClient();
    void client.rpc('mark_teacher_feedback_seen').then(({ error: rpcError }) => {
      // A schema without 0101 has no RPC; a network blip is not worth a
      // message either. The badge simply stays until the next visit.
      if (rpcError && !['PGRST202', '42883'].includes(String(rpcError.code ?? ''))) {
        setError('Could not mark this as read.');
      } else if (!rpcError) {
        router.refresh();
      }
    });
  }, [items.length, markSeen, router]);

  if (items.length === 0) return null;

  return (
    <div className="space-y-2" data-testid={testId}>
      {items.map((item) => (
        <div key={item.id} className="rounded-xl border-l-4 border-amber-400 bg-amber-50/60 p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-amber-900">
            {teacherFeedbackHeading(item.teacherName)}
          </p>
          <p className="mt-1 whitespace-pre-line text-sm leading-6 text-stone-800">{item.comment}</p>
          <p className="mt-1 text-[11px] text-stone-500">{item.age}</p>
        </div>
      ))}
      {error && <p role="status" className="text-xs text-stone-500">{error}</p>}
    </div>
  );
}
