import { NextRequest, NextResponse } from 'next/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { isErrorAction, isErrorKind } from '@/lib/observability/error-labels.mjs';

export const dynamic = 'force-dynamic';

const PAGES = new Set(['/', '/dashboard', '/labs', '/review', '/teacher', '/week/[n]', '/other']);
const MAX_BODY_BYTES = 2048;

async function readSmallJson(request: NextRequest): Promise<unknown> {
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) throw new Error('too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_body');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('too_large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function POST(request: NextRequest) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return new NextResponse(null, { status: 415 });
  }

  let value: unknown;
  try {
    value = await readSmallJson(request);
  } catch (error) {
    return new NextResponse(null, { status: error instanceof Error && error.message === 'too_large' ? 413 : 400 });
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return new NextResponse(null, { status: 400 });
  const event = value as Record<string, unknown>;
  const keys = Object.keys(event).sort().join(',');
  if (keys !== 'action,eventKind,page' || typeof event.page !== 'string' || !PAGES.has(event.page)
      || !isErrorAction(event.action) || !isErrorKind(event.eventKind)) {
    return new NextResponse(null, { status: 400 });
  }

  const admin = createAdminSupabase();
  if (!admin) return new NextResponse(null, { status: 204 });
  try {
    await admin.rpc('record_app_error', {
      p_page: event.page,
      p_action: event.action,
      p_event_kind: event.eventKind,
    });
  } catch {
    // Logging is best effort and must never create a second error loop.
  }
  // Do not return DB details, and never ask the client to retry an event.
  return new NextResponse(null, { status: 204 });
}
