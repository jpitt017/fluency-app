import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import reasons from './input-reasons.json';
import { restoreInputAnswer } from './input-feedback.mjs';
import { inputAnswerKey } from './input-attempts.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import type { SavedInputAnswer, SavedInputAnswers } from './week-input-types';

type Skill = 'reading' | 'listening';
type SavedInputs = Record<Skill, SavedInputAnswers>;

/** Read only this learner's answers. Never project the unanswered answer bank. */
export async function loadSavedInputAnswers(week: number): Promise<SavedInputs> {
  const result: SavedInputs = { reading: {}, listening: {} };
  if (!Number.isInteger(week) || week < 1 || week > 32) return result;
  try {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    if (!client || !user) return result;
    const { data, error } = await client.from('week_input_answers')
      .select('skill,item_id,answer,correct,created_at,updated_at')
      .eq('user_id', user.id)
      .eq('week_number', week);
    if (error) return result;
    for (const row of data ?? []) {
      if ((row.skill !== 'reading' && row.skill !== 'listening') || typeof row.item_id !== 'string') continue;
      const skill: Skill = row.skill;
      const item = details[skill].weeks.find((entry) => entry.week === week)?.questions
        // A rewritten question has a new answer key: an answer to its older
        // version is not restored against the new question.
        .find((question) => inputAnswerKey(question) === row.item_id);
      if (!item) continue;
      const reviewed = reasons.items.find((entry) => entry.week === week && entry.skill === skill && entry.id === item.id);
      const feedback = restoreInputAnswer(item, row, reviewed) as SavedInputAnswer | null;
      if (feedback) result[skill][item.id] = feedback;
    }
  } catch (error) {
    console.error('[week-input] Could not load saved answers:', error);
  }
  return result;
}
