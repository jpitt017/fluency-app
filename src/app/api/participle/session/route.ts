import { NextResponse } from 'next/server';
import { labsParticipleItems } from '@/lib/curriculum/participle-practice.mjs';
import { loadParticipleHistory } from '@/lib/curriculum/participle-history';
import { PAST_PARTICIPLE_GROUPS } from '@/lib/curriculum/past-participles.mjs';

/**
 * One Labs "Verb forms" round: learner-safe items only (prompt, base cue,
 * choose options). The answers never leave the server list, so there is
 * nothing to leak here — marking is POST /api/participle/mark.
 *
 * A signed-in learner's stored attempts rank the round, so the next round
 * leads with verbs they have not practised or got wrong; signed-out visitors
 * get the fixed rotation.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const groupParam = (params.get('group') ?? 'ALL').toUpperCase();
  const group = groupParam === 'ALL' ? 'ALL' : PAST_PARTICIPLE_GROUPS.find((g) => g.toUpperCase() === groupParam);
  if (!group) {
    return NextResponse.json({ error: 'Choose a verb group.' }, { status: 400 });
  }
  const offsetRaw = Number(params.get('offset') ?? 0);
  const offset = Number.isInteger(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;
  const history = await loadParticipleHistory();
  return NextResponse.json(
    { items: labsParticipleItems(group, offset, history) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
