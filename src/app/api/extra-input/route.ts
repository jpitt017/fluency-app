import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { EXTRA_INPUT_DAY_FULL, extraInputEntry, saveExtraInput } from '@/lib/curriculum/extra-input.mjs';

/** Add or remove the learner's own extra listening and reading (task 49 · 5.7). */
async function signedInClient() {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  return client && user ? { client, user } : null;
}

export async function POST(request: Request) {
  const session = await signedInClient();
  if (!session) return NextResponse.json({ error: 'Sign in to save your minutes.' }, { status: 401 });
  const entry = extraInputEntry(await request.json().catch(() => null));
  if (!entry) return NextResponse.json({ error: 'Please check the minutes and the note.' }, { status: 400 });
  const saved = await saveExtraInput(session.client, entry);
  if (saved.dayFull) return NextResponse.json({ error: EXTRA_INPUT_DAY_FULL, dayFull: true }, { status: 409 });
  if (!saved.ok) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  return NextResponse.json({ saved: true }, { status: 201 });
}

export async function DELETE(request: Request) {
  const session = await signedInClient();
  if (!session) return NextResponse.json({ error: 'Sign in to change your minutes.' }, { status: 401 });
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 400 });
  const { error } = await session.client.from('extra_input_log').delete().eq('id', id).eq('user_id', session.user.id);
  if (error) {
    console.error('[extra-input] could not remove minutes:', error.message);
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }
  return NextResponse.json({ removed: true });
}
