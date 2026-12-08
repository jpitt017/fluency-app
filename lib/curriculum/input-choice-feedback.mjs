/** One display path for both new and restored choice feedback, in every week.
 * Authored reasons often already contain the evidence. Do not render the same
 * source again as both a corrected sentence and a separate quotation.
 */
export function choiceFeedbackText(marked) {
  let quoted = false;
  const seen = new Set();
  const teaching = [...new Set([marked.reason, marked.whyNot].filter(Boolean))].join(' ');
  const reason = teaching.replace(/“([^”]+)”|"([^"\n]+)"/g, (_match, curly, straight) => {
    const text = curly ?? straight;
    const normalized = text.toLocaleLowerCase('en-GB');
    if (seen.has(normalized)) return '';
    seen.add(normalized);
    // A numeric title is context, not the evidence quotation.
    if (quoted || !/^\p{L}/u.test(text)) return text;
    quoted = true;
    return `“${text.replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase('en-GB'))}”`;
  });
  if (quoted) return reason;
  const source = String(marked.sourceLine ?? marked.correctSentence ?? '').trim();
  if (!source) return reason;
  const quote = source.replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase('en-GB'));
  // Also handle an authored reason that is simply the source without quotes.
  const position = reason.toLocaleLowerCase('en-GB').indexOf(source.toLocaleLowerCase('en-GB'));
  if (position >= 0) return `${reason.slice(0, position)}“${quote}”${reason.slice(position + source.length)}`;
  return [reason, `“${quote}”`].filter(Boolean).join(' ');
}
