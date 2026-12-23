import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { addWordsToKnow, setWordKept } from '@/lib/curriculum/extra-words.mjs';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';

/**
 * "These words go into Review" (task 49 · 5.1–5.4).
 *
 * The browser names only the week, the skill and a tick. The words, their
 * meanings and their sentences come from the course content here on the server.
 * With `id` and `kept` one word is ticked or unticked first; the answer is
 * always the whole list, because unticking a word can let a waiting one in.
 */
const RequestSchema = z.object({
  week: z.number().int().min(1).max(32),
  skill: z.enum(['reading', 'listening']),
  id: z.string().uuid().optional(),
  kept: z.boolean().optional(),
}).refine((body) => (body.id === undefined) === (body.kept === undefined));

export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to save your words.' }, { status: 401 });
  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 400 });
  const { week, skill, id, kept } = parsed.data;

  const current = await readStoredCurrentWeek(client, user.id);
  if (current === null) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  if (week > current) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });

  // The same gates that open the word meanings and the transcript: every
  // question has a saved, final answer.
  const content = await loadLearnerWeek(week);
  const finished = skill === 'reading' ? content?.readingSupport.questionsAnswered : content?.listeningSupport.transcriptUnlocked;
  if (!content || !finished) return NextResponse.json({ error: 'Please check every answer first.' }, { status: 400 });
  const words = (skill === 'reading' ? content.readingSupport : content.listeningSupport).support?.wordsToKnow ?? [];
  const source = skill === 'reading'
    ? details.reading.weeks.find((entry) => entry.week === week)?.text
    : details.listening.weeks.find((entry) => entry.week === week)?.script;

  const admin = createAdminSupabase();
  if (!admin) {
    console.error('[extra-words] admin client is not configured');
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }
  if (id !== undefined && kept !== undefined) {
    const choice = await setWordKept(client, id, kept);
    if (!choice.supported) return NextResponse.json({ supported: false, items: [] });
    if (!choice.ok) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: choice.notFound ? 404 : 503 });
  }
  const result = await addWordsToKnow({ client, admin, userId: user.id, week, skill, words, text: source ?? '' });
  if (!result.supported) return NextResponse.json({ supported: false, items: [] });
  if (!result.ok) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  return NextResponse.json({ supported: true, items: result.items }, { headers: { 'Cache-Control': 'no-store' } });
}
