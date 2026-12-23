/** "used to / would (Light)" is a teacher's label; learners see the form only. */
/** @param {string} form */
export function learnerFormName(form) {
  return form.replace(/\s*\(Light[^)]*\)$/, '');
}

/**
 * Cut the See it text at the authored forms, which are listed in text order.
 * @param {string} text
 * @param {{ text: string, form: string }[]} forms
 * @returns {{ text: string, form?: string }[]}
 */
export function splitNotice(text, forms) {
  /** @type {{ text: string, form?: string }[]} */
  const parts = [];
  let from = 0;
  for (const { text: phrase, form } of forms) {
    const at = text.indexOf(phrase, from);
    if (at < 0) continue;
    if (at > from) parts.push({ text: text.slice(from, at) });
    parts.push({ text: phrase, form });
    from = at + phrase.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}
