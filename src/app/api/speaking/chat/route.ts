import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { createServerSupabase } from '@/utils/supabase/server';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { safeChatReply } from '@/lib/b1b2/chat-language.mjs';
import { helpfulPart3Fallback } from '@/lib/b1b2/part3-feedback.mjs';
import { buildPartnerSystemPrompt } from '@/lib/b1b2/partner-prompt.mjs';
import { decisionChangeReply, regulatePartnerReply } from '@/lib/b1b2/part3-partner-guard.mjs';
import { PARTNER_MODEL, PARTNER_FALLBACK_MODEL, requestPartnerWithFallback } from '@/lib/b1b2/partner-completion.mjs';
import { agreementReply, isAgreementSummary, isLikelyNonEnglishTurn, recastPartnerReply } from '@/lib/b1b2/part3-partner-behaviour.mjs';
import { logAiRequest } from '@/lib/b1b2/observability';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import {
  sanitizeLearnerText,
  wrapLearnerSubmission,
} from '@/lib/b1b2/prompt-guard';

const ENDPOINT = '/api/speaking/chat';
const MODEL_ID = PARTNER_MODEL;

function getGroqClient(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }
  return new Groq({ apiKey });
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
  let partnerFallbackUsed = false;

  try {
    const guard = await enforceAiUsage(supabase, ENDPOINT, 1);
    isSignedIn = Boolean(guard.userId);
    if (!guard.allowed && guard.response) {
      statusCode = guard.response.status;
      return guard.response;
    }

    let groq: Groq;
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

    const body = (await req.json().catch(() => ({}))) as SpeakingChatBody;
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

    const requestedWeek =
      typeof body.weekNumber === 'number' &&
      Number.isInteger(body.weekNumber) &&
      body.weekNumber >= 1 &&
      body.weekNumber <= 32
        ? body.weekNumber
        : null;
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

    const partner = await requestPartnerWithFallback((params) => groq.chat.completions.create(params), {
      model: MODEL_ID,
      messages: [{ role: 'system', content: systemPrompt }, ...sanitizedMessages],
      temperature: 0.65,
      max_completion_tokens: 1024,
      reasoning_effort: 'low',
      include_reasoning: false,
    });

    partnerFallbackUsed = partner.fallbackUsed;
    const completion = partner.completion;
    promptTokens = completion.usage?.prompt_tokens ?? 0;
    completionTokens = completion.usage?.completion_tokens ?? 0;

    const lastLearnerMessage = [...sanitizedMessages].reverse().find((message) => message.role === 'user')?.content ?? '';
    const agreedReply = discussOptions.length
      ? agreementReply({ transcript: lastLearnerMessage, messages: sanitizedMessages, options: discussOptions, decisionTask: discussDecision })
      : null;
    const recastReply = discussOptions.length && !isLikelyNonEnglishTurn(lastLearnerMessage)
      ? recastPartnerReply({ transcript: lastLearnerMessage, options: discussOptions })
      : null;
    const changedReply = discussOptions.length && !agreedReply && !recastReply
      ? decisionChangeReply({ transcript: lastLearnerMessage, messages: sanitizedMessages, options: discussOptions })
      : null;
    const modelReply = completion.choices[0]?.message?.content;
    const guardedModelReply = !agreedReply && isAgreementSummary(modelReply)
      ? 'Which option would you like us to choose together?'
      : modelReply;
    // The same D1–D6 guardrails as the recorded partner (task 34c).
    const regulated = !agreedReply && !recastReply && !changedReply && !(guardedModelReply && isAgreementSummary(guardedModelReply))
      ? regulatePartnerReply({
          reply: guardedModelReply ?? '',
          messages: sanitizedMessages,
          learnerTurn: lastLearnerMessage,
          options: discussOptions,
          scenario,
          decisionTask: discussDecision,
        })
      : guardedModelReply;
    const reply = safeChatReply(agreedReply || recastReply || changedReply || regulated, week, {
      learnerTurn: lastLearnerMessage,
      history: sanitizedMessages,
      options: discussOptions,
      helpfulFallback: helpfulPart3Fallback,
    });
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
      model: partnerFallbackUsed ? PARTNER_FALLBACK_MODEL : MODEL_ID,
      statusCode,
      latencyMs: Date.now() - startedAt,
      inputChars,
      promptTokens,
      completionTokens,
      errorMessage,
    }, isSignedIn);
  }
}
