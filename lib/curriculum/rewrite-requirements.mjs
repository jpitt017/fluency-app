/**
 * The form each Rewrite item is practising. The AI sees this as the required
 * form, and a correction is only trusted when it keeps this form (checked by
 * matching the authored key or an accepted equivalent).
 */
export const REWRITE_REQUIRED_FORMS = Object.freeze({
  'W1-R1': 'present perfect continuous with since',
  'W1-R2': 'past perfect with when and already',
  'W1-R3': 'while + past continuous, with the past simple for the short event',
  'W2-R1': 'be going to + verb',
  'W2-R2': 'will + verb with as soon as + present simple',
  'W2-R3': 'present continuous for a fixed arrangement',
  'W3-R1': "don't have to + verb",
  'W3-R2': "mustn't + verb",
  'W3-R3': 'Could I + verb for permission',
  'W4-R1': 'past passive (was/were + past participle)',
  'W4-R2': 'present passive (am/is/are + past participle)',
  'W4-R3': 'past passive (was/were + past participle)',
});

export function requiredFormFor(itemId, fallback = '') {
  return REWRITE_REQUIRED_FORMS[itemId] ?? fallback;
}
