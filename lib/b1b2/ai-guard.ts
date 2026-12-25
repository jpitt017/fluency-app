import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dailyLimitMessage } from './usage-messages.mjs';
import { DAILY_LIMITS, isExemptUser } from './ai-usage-costs.mjs';

export type AiEndpoint =
  | '/api/speaking/chat'
  | '/api/speaking/evaluate'
  | '/api/writing/correct'
  | '/api/review/check-rewrite';

export interface AiGuardResult {
  allowed: boolean;
  userId?: string;
  tier?: 'free' | 'pilot' | 'pro' | 'staff';
  headers: Record<string, string>;
  response?: NextResponse;
  /** Which limit refused the request: today's allowance, or too many in a minute. */
  limit?: 'day' | 'minute';
}

/**
 * Atomic, route-level AI usage enforcement backed by Postgres `consume_ai_usage`
 * (which acquires a per-user advisory xact lock in one transaction).
 * Enforcing inside each API route guarantees quota checks even if middleware/proxy
 * is bypassed and supports dynamic unit weighting (e.g. audio Whisper > text writing).
 *
 * Task 34c · E2 adds two paths that need no migration:
 *   - `units: 0` authorises a request without charging it, for the later turns
 *     of a Part 3 conversation that was already paid for on its first turn. The
 *     caller has still signed in, and the turn cap bounds the conversation.
 *   - an allowlisted tester/owner id (`AI_LIMIT_EXEMPT_USER_IDS`) skips the
 *     daily and per-minute charge entirely.
 */
export async function enforceAiUsage(
  supabase: SupabaseClient | null,
  endpoint: AiEndpoint,
  units: number,
): Promise<AiGuardResult> {
  if (!supabase) {
    console.error('[ai-guard] authentication and usage controls are not configured');
    return {
      allowed: false,
      headers: {},
      response: NextResponse.json(
        { error: 'Something went wrong. Please try again, or message your teacher.' },
        { status: 503 },
      ),
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      allowed: false,
      headers: {},
      response: NextResponse.json({ error: 'Sign in to use AI learning features.' }, { status: 401 }),
    };
  }

  const readOnly = Math.round(Number(units)) === 0;
  const safeUnits = Math.max(1, Math.min(20, Math.round(units)));

  // A tester or the owner is never stopped by the daily cap.
  if (isExemptUser(user.id, process.env)) {
    return {
      allowed: true,
      userId: user.id,
      tier: 'staff',
      headers: {
        'X-AI-Usage-Remaining-Minute': '999',
        'X-AI-Usage-Remaining-Day': '999',
        'X-AI-Usage-Tier': 'staff',
        'X-AI-Daily-Limit': String(DAILY_LIMITS.staff),
        'X-AI-Units-Charged': '0',
        'X-AI-Usage-Exempt': 'true',
      },
    };
  }

  // An authorised, uncharged request: report the current status, charge nothing.
  if (readOnly) {
    const { data: status } = await supabase.rpc('get_ai_usage_status');
    const tier: NonNullable<AiGuardResult['tier']> = ['pilot', 'pro', 'staff'].includes(status?.tier) ? status.tier : 'free';
    return {
      allowed: true,
      userId: user.id,
      tier,
      headers: {
        'X-AI-Usage-Remaining-Minute': '0',
        'X-AI-Usage-Remaining-Day': String(status?.daily_units_remaining ?? 0),
        'X-AI-Usage-Tier': tier,
        'X-AI-Daily-Limit': String(status?.daily_unit_limit ?? DAILY_LIMITS[tier]),
        'X-AI-Units-Charged': '0',
      },
    };
  }

  const { data, error } = await supabase.rpc('consume_ai_usage', {
    p_endpoint: endpoint,
    p_units: safeUnits,
  });

  if (error || !data || typeof data.allowed !== 'boolean') {
    console.error('consume_ai_usage failed:', error?.message ?? 'Invalid response');
    return {
      allowed: false,
      userId: user.id,
      headers: {},
      response: NextResponse.json(
        { error: 'AI services are temporarily unavailable. Please try again shortly.' },
        { status: 503 },
      ),
    };
  }

  const tier: NonNullable<AiGuardResult['tier']> = ['pilot', 'pro', 'staff'].includes(data.tier) ? data.tier : 'free';
  const headers: Record<string, string> = {
    'X-AI-Usage-Remaining-Minute': String(data.minute_remaining ?? 0),
    'X-AI-Usage-Remaining-Day': String(data.daily_units_remaining ?? 0),
    'X-AI-Usage-Tier': tier,
    'X-AI-Daily-Limit': String(data.daily_unit_limit ?? DAILY_LIMITS[tier]),
    'X-AI-Units-Charged': String(safeUnits),
  };

  if (!data.allowed) {
    const retryAfter = Math.max(1, Number(data.retry_after_seconds) || 60);
    return {
      allowed: false,
      userId: user.id,
      tier,
      headers,
      limit: data.reason === 'daily_limit' ? 'day' : 'minute',
      response: NextResponse.json(
        {
          error:
            data.reason === 'daily_limit'
              ? dailyLimitMessage(tier, process.env.NEXT_PUBLIC_PILOT_PRICING_ENABLED === 'true')
              : 'You are practising too quickly. Please wait a few seconds before trying again.',
          retryAfterSeconds: retryAfter,
          tier,
        },
        {
          status: 429,
          headers: {
            ...headers,
            'Retry-After': String(retryAfter),
          },
        },
      ),
    };
  }

  return {
    allowed: true,
    userId: user.id,
    tier,
    headers,
  };
}
