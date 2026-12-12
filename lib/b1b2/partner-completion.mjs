/** Part 3 uses plain text normally. If the model attempts a tool call or
 * returns malformed JSON, retry exactly once with an explicit JSON envelope. */
function code(error) {
  return error?.error?.code ?? error?.error?.error?.code ?? error?.code ?? '';
}
function decodeReply(value) {
  const text = String(value ?? '').trim();
  if (!text) throw Object.assign(new Error('Empty partner reply'), { code: 'invalid_json' });
  if (!text.startsWith('{')) return text;
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw Object.assign(new Error('Invalid partner JSON'), { code: 'invalid_json' }); }
  if (typeof parsed?.reply !== 'string' || !parsed.reply.trim()) throw Object.assign(new Error('Invalid partner JSON'), { code: 'invalid_json' });
  return parsed.reply.trim();
}
function withText(result, text) {
  return { ...result, choices: result.choices.map((choice, index) => index ? choice : { ...choice, message: { ...choice.message, content: text } }) };
}
export async function requestPartnerCompletion(create, params) {
  try {
    const result = await create({ ...params, response_format: { type: 'text' } });
    return withText(result, decodeReply(result.choices?.[0]?.message?.content));
  } catch (error) {
    const type = code(error);
    if (type !== 'tool_use_failed' && type !== 'invalid_json' && type !== 'json_validate_failed') throw error;
    // Never log provider text or learner messages, only a known error type.
    console.warn(`[speaking-partner] retry: ${type}`);
    const messages = params.messages.map((message, index) => index === 0 && message.role === 'system'
      ? { ...message, content: `${message.content}\n\nReply with a JSON object containing one string field named reply. Do not call tools.` } : message);
    const result = await create({ ...params, messages, response_format: { type: 'json_object' } });
    const raw = String(result.choices?.[0]?.message?.content ?? '').trim();
    if (!raw.startsWith('{')) throw Object.assign(new Error('Invalid partner JSON'), { code: 'invalid_json' });
    return withText(result, decodeReply(raw));
  }
}

export const PARTNER_MODEL = 'openai/gpt-oss-120b';
export const PARTNER_FALLBACK_MODEL = 'openai/gpt-oss-20b';
/** Retry each provider's formatting errors as above; if the primary still
 * fails, try the smaller model without ever logging learner content. */
export async function requestPartnerWithFallback(create, params) {
  try {
    return { completion: await requestPartnerCompletion(create, { ...params, model: PARTNER_MODEL }), fallbackUsed: false };
  } catch {
    console.warn('[speaking-partner] primary unavailable; trying fallback');
    return { completion: await requestPartnerCompletion(create, { ...params, model: PARTNER_FALLBACK_MODEL }), fallbackUsed: true };
  }
}
