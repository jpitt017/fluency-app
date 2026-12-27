/**
 * Dates on the teacher pages: British style, Madrid time, the same on every
 * computer: "25 December 2026, 20:13".
 */
const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** @param {string} iso */
export function teacherDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  // Built from the parts: browsers do not agree on "at" or a comma.
  const part = Object.fromEntries(parts.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${part.day} ${part.month} ${part.year}, ${part.hour}:${part.minute}`;
}
