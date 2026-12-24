import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { readDeletionGeneration } from '@/lib/b1b2/deletion-generation.mjs';
import { freshRecordingKeyId } from '@/lib/b1b2/recording-key.mjs';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { sendIssueAlert } from '@/lib/issues/email';

const ReportCardSchema = z.object({
  cardId: z.string().uuid(),
  cardType: z.enum(['error', 'vocab', 'extra']),
  reason: z.string().trim().min(1, 'Please tell us briefly why you are reporting this card.').max(500),
  learnerAnswer: z.string().trim().max(600).optional(),
});

export const REPORTED_CARD_PREFIX = '[Reported Review card]';

export async function POST(request: NextRequest) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) {
    return NextResponse.json({ error: 'Sign in to report a card.' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = ReportCardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Please add a short reason.' },
      { status: 400 },
    );
  }

  const admin = createAdminSupabase();
  if (!admin) {
    return NextResponse.json({ error: 'Reports are not available right now.' }, { status: 503 });
  }

  const { cardId, cardType, reason, learnerAnswer } = parsed.data;

  let cardDetails = '';
  if (cardType === 'error') {
    const { data: card, error: cardErr } = await admin
      .from('error_review_cards')
      .select('id, category, prompt_sentence, corrected_sentence, context_sentence, explanation')
      .eq('id', cardId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (cardErr || !card) {
      return NextResponse.json({ error: 'We could not find this card.' }, { status: 404 });
    }

    const { error: hideErr } = await admin
      .from('error_review_cards')
      .update({ suspended: true })
      .eq('id', cardId)
      .eq('user_id', user.id);
    if (hideErr) {
      console.error('[review/report] could not hide error card:', hideErr.message);
      return NextResponse.json({ error: 'Could not hide this card. Please try again.' }, { status: 503 });
    }

    cardDetails = [
      `${REPORTED_CARD_PREFIX}`,
      `Card type: error (${card.category})`,
      `Card ID: ${card.id}`,
      `Prompt: ${card.prompt_sentence}`,
      `Corrected: ${card.corrected_sentence}`,
      card.context_sentence ? `Context: ${card.context_sentence}` : null,
      card.explanation ? `Card reason: ${card.explanation}` : null,
      `Learner reason: ${reason}`,
    ]
      .filter(Boolean)
      .join('\n');
  } else if (cardType === 'extra') {
    const { data: word, error: hideErr } = await admin
      .from('learner_extra_words')
      .update({ status: 'reported' })
      .eq('id', cardId)
      .eq('user_id', user.id)
      .in('status', ['active', 'waiting'])
      .select('id, source, week_number, skill, term, sentence, meaning, meaning_es, meaning_source')
      .maybeSingle();
    if (hideErr) {
      console.error('[review/report] could not hide extra word:', hideErr.message);
      return NextResponse.json({ error: 'Could not hide this card. Please try again.' }, { status: 503 });
    }
    if (!word) return NextResponse.json({ error: 'We could not find this card.' }, { status: 404 });

    cardDetails = [
      `${REPORTED_CARD_PREFIX}`,
      `Card type: ${word.source === 'personal' ? 'saved word' : 'Words to know'} (Week ${word.week_number}, ${word.skill})`,
      `Card ID: ${word.id}`,
      `Word: ${word.term}`,
      word.meaning ? `Meaning${word.meaning_source === 'ai' ? ' (made with AI)' : ''}: ${word.meaning}` : null,
      word.meaning_es ? `Spanish: ${word.meaning_es}` : null,
      word.sentence ? `Example: ${word.sentence}` : null,
      `Learner reason: ${reason}`,
    ]
      .filter(Boolean)
      .join('\n');
  } else {
    const { data: vocabCard, error: vocabErr } = await admin
      .from('vocab_cards')
      .select('id, vocab_item_id, vocab_items(term, definition, example)')
      .eq('id', cardId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (vocabErr || !vocabCard) {
      return NextResponse.json({ error: 'We could not find this card.' }, { status: 404 });
    }

    const { error: hideErr } = await admin
      .from('vocab_cards')
      .update({ suspended: true })
      .eq('id', cardId)
      .eq('user_id', user.id);
    if (hideErr) {
      console.error('[review/report] could not hide vocab card:', hideErr.message);
      return NextResponse.json({ error: 'Could not hide this card. Please try again.' }, { status: 503 });
    }

    const item = Array.isArray(vocabCard.vocab_items)
      ? vocabCard.vocab_items[0]
      : vocabCard.vocab_items;

    cardDetails = [
      `${REPORTED_CARD_PREFIX}`,
      'Card type: vocab',
      `Card ID: ${vocabCard.id}`,
      item?.term ? `Word: ${item.term}` : null,
      item?.definition ? `Meaning: ${item.definition}` : null,
      item?.example ? `Example: ${item.example}` : null,
      `Learner reason: ${reason}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  let generation: string | null = null;
  let reportId: string = crypto.randomUUID();
  try {
    generation = await readDeletionGeneration(admin, user.id, request.headers);
    reportId = await freshRecordingKeyId(admin, generation);
  } catch {
    // Fallback UUID is safe when 0081 sequence is unavailable.
  }

  const { error: insertErr } = await admin.from('issue_reports').insert({
    id: reportId,
    user_id: user.id,
    type: 'feedback',
    status: 'New',
    message: cardDetails.slice(0, 4000),
    page_url: '/review',
    current_week: await currentLearnerWeek(),
    app_version: (process.env.VERCEL_GIT_COMMIT_SHA || process.env.APP_VERSION || 'unknown').slice(0, 80),
    last_answer: learnerAnswer ? learnerAnswer.slice(0, 1000) : null,
    ...(generation ? { data_deletion_generation: generation } : {}),
  });

  if (insertErr) {
    console.error('[review/report] failed to insert report:', insertErr.message);
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }

  await sendIssueAlert(admin, reportId);
  return NextResponse.json({ ok: true, hidden: true, cardId }, { status: 201 });
}
