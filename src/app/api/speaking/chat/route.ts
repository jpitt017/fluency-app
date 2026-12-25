import { NextRequest, NextResponse } from 'next/server';
import { AI_TIME_LIMITS, createGroqClient, type GroqClient } from '@/lib/b1b2/groq-client';
import { createServerSupabase } from '@/utils/supabase/server';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { buildPartnerSystemPrompt } from '@/lib/b1b2/partner-prompt.mjs';
import { composePart3PartnerReply, partnerReplyLogLabel } from '@/lib/b1b2/part3-partner-reply.mjs';
import { PARTNER_MODEL, PARTNER_FALLBACK_MODEL, requestPartnerWithFallback } from '@/lib/b1b2/partner-completion.mjs';
import { isAgreementSummary, isLikelyNonEnglishTurn } from '@/lib/b1b2/part3-partner-behaviour.mjs';
import { logAiRequest } from '@/lib/b1b2/observability';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import {
  sanitizeLearnerText,
  wrapLearnerSubmission,
} from '@/lib/b1b2/prompt-guard';

const ENDPOINT = '/api/speaking/chat';
const MODEL_ID = PARTNER_MODEL;

function getGroqClient(): GroqClient {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }
  return createGroqClient({ apiKey, totalMs: AI_TIME_LIMITS.shortRequestMs });
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface SpeakingChatBody {
  messages?: ChatMessage[];
  scenario?: string;
  targetPhrase?: string;
  weekNumber?: number;
  /** 'labs' for a topic from Practice, which is open for every published week. */
  source?: string;
  discussAndDecide?: {
    topic?: string;
    prompt?: string;
    options?: string[];
    decisionTask?: string;
  };
  context?: {
    sessionTitle?: string;
    keyLanguage?: string[];
  };
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const supabase = await createServerSupabase();
  let statusCode = 200;
  let inputChars = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let errorMessage: string | null = null;
  let isSignedIn = false;
  let replySource: string | null = null;
  let partnerFallbackUsed = false;

  try {
    const body = (await req.json().catch(() => ({}))) as SpeakingChatBody;
    const requestedWeek =
      typeof body.weekNumber === 'number' &&
      Number.isInteger(body.weekNumber) &&
      body.weekNumber >= 1 &&
      body.weekNumber <= 32
        ? body.weekNumber
        : null;
    // Before the guard, so a closed week costs no AI check. The guard itself
    // answers a signed-out request.
    const user = supabase && requestedWeek !== null ? (await supabase.auth.getUser()).data.user : null;
    if (user && requestedWeek !== null) {
      isSignedIn = true;
      const access = await checkWeekOpen({ client: supabase, userId: user.id, week: requestedWeek, practice: body.source === 'labs' });
      if (!access.ok) {
        statusCode = access.status;
        return NextResponse.json({ error: access.error }, { status: statusCode });
      }
    }

    const guard = await enforceAiUsage(supabase, ENDPOINT, 1);
    isSignedIn = Boolean(guard.userId);
    if (!guard.allowed && guard.response) {
      statusCode = guard.response.status;
      return guard.response;
    }

    let groq: GroqClient;
    try {
      groq = getGroqClient();
    } catch {
      statusCode = 503;
      const failure = await providerFailureResponse({
        admin: supabase,
        endpoint: ENDPOINT,
        model: MODEL_ID,
        error: Object.assign(new Error('GROQ_API_KEY is not configured'), { status: 401 }),
        workSaved: false,
        headers: guard.headers,
      });
      errorMessage = failure.errorMessage;
      return failure.response;
    }

    const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-14) : [];
    const discuss = body.discussAndDecide;
    const discussOptions: string[] = Array.isArray(discuss?.options)
      ? discuss.options
          .map((item) => sanitizeLearnerText(item, 80).text)
          .filter(Boolean)
          .slice(0, 6)
      : [];
    const discussDecision = discuss?.decisionTask
      ? sanitizeLearnerText(discuss.decisionTask, 180).text
      : '';
    const scenario = sanitizeLearnerText(
      discuss?.topic ||
        discuss?.prompt ||
        body.scenario ||
        body.context?.sessionTitle ||
        'A natural workplace or everyday B1 → B2 conversation',
      300,
    ).text;
    const targetPhrase = sanitizeLearnerText(
      body.targetPhrase ||
        (Array.isArray(body.context?.keyLanguage) ? body.context.keyLanguage.join(', ') : ''),
      300,
    ).text;

    if (rawMessages.length === 0) {
      statusCode = 400;
      return NextResponse.json(
        { error: 'At least one message is required.' },
        { status: 400, headers: guard.headers },
      );
    }

    const sanitizedMessages = rawMessages.map((m) => {
      const clean = sanitizeLearnerText(m.content, 1000).text;
      inputChars += clean.length;
      return {
        role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        content: m.role === 'assistant' ? clean : wrapLearnerSubmission(clean),
      };
    });

    const priorSummary = sanitizedMessages.find((message) => message.role === 'assistant' && isAgreementSummary(message.content));
    if (priorSummary) return NextResponse.json({ reply: priorSummary.content, countsAsEnglish: true }, { headers: guard.headers });

    const week = requestedWeek ?? (await currentLearnerWeek());

    // The same reviewed prompt the spoken Part 3 turn route uses, so typed
    // and recorded discussions get an identical partner.
    const systemPrompt = buildPartnerSystemPrompt({
      week,
      scenario,
      targetPhrase,
      discussOptions,
      discussDecision,
    });

    // The same shared partner turn as the recorded Part 3 route (task 41).
    const plainMessages = rawMessages.map((m) => ({
      role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: sanitizeLearnerText(m.content, 1000).text,
    }));
    const lastUserIndex = plainMessages.map((message) => message.role).lastIndexOf('user');
    const lastLearnerMessage = lastUserIndex >= 0 ? plainMessages[lastUserIndex].content : '';
    const earlierMessages = lastUserIndex >= 0 ? plainMessages.slice(0, lastUserIndex) : plainMessages;
    const composed = await composePart3PartnerReply({
      complete: async (systemContent: string, history: { role: 'user' | 'assistant'; content: string }[]) => {
        const partner = await requestPartnerWithFallback((params) => groq.chat.completions.create(params), {
          model: MODEL_ID,
          messages: [
            { role: 'system', content: systemContent },
            ...[...history, ...(lastUserIndex >= 0 ? [{ role: 'user' as const, content: lastLearnerMessage }] : [])]
              .map((m) => ({ role: m.role, content: m.role === 'assistant' ? m.content : wrapLearnerSubmission(m.content) })),
          ],
          temperature: 0.65,
          max_completion_tokens: 1024,
          reasoning_effort: 'low',
          include_reasoning: false,
        });
        promptTokens += partner.completion.usage?.prompt_tokens ?? 0;
        completionTokens += partner.completion.usage?.completion_tokens ?? 0;
        return { text: partner.completion.choices[0]?.message?.content ?? '', fallbackUsed: partner.fallbackUsed };
      },
      systemPrompt,
      learnerTurn: lastLearnerMessage,
      messages: earlierMessages,
      options: discussOptions,
      decisionTask: discussDecision,
      scenario,
      week,
      countsAsEnglish: !discussOptions.length || !isLikelyNonEnglishTurn(lastLearnerMessage),
    });
    partnerFallbackUsed = composed.partnerFallbackUsed;
    replySource = composed.source;
    const reply = composed.reply;
    const countsAsEnglish = !discussOptions.length || !isLikelyNonEnglishTurn(lastLearnerMessage);

    return NextResponse.json({ reply, countsAsEnglish }, { headers: guard.headers });
  } catch (err: unknown) {
    const failure = await providerFailureResponse({
      admin: supabase,
      endpoint: ENDPOINT,
      model: MODEL_ID,
      error: err,
      workSaved: false,
    });
    statusCode = failure.status;
    errorMessage = failure.errorMessage;
    return failure.response;
  } finally {
    await logAiRequest(supabase, {
      endpoint: ENDPOINT,
      model: partnerReplyLogLabel(partnerFallbackUsed ? PARTNER_FALLBACK_MODEL : MODEL_ID, replySource),
      statusCode,
      latencyMs: Date.now() - startedAt,
      inputChars,
      promptTokens,
      completionTokens,
      errorMessage,
    }, isSignedIn);
  }
}
