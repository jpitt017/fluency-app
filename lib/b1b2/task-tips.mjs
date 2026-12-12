/** Optional suggestions, never learner errors. Produce at most two grounded,
 * deterministic examples; keep the learner's original English in Better. */
export function taskTips(text, { weekNumber = null, targetWords = [] } = {}) {
  const source = String(text ?? ''), tips = [];
  const add = (pattern, tip) => { if (pattern.test(source)) tips.push(tip); };
  if (weekNumber === 2) {
    const meeting = /\bI meet (my [^.?!]{1,90}?(?:on (?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)[^.?!]*))(?=[.?!]|$)/i.exec(source);
    if (meeting) tips.push(`For an arrangement, try: “I'm meeting ${meeting[1]}.”`);
    add(/\bI take a rest\b/i, 'For a future plan, you could say “I\'ll take a rest”.');
    add(/\bI stay home\b/i, 'For a future plan, you could say “I\'ll stay home”.');
  }
  add(/\bI already paid\b/i, 'For a recent payment, you could say “I\'ve already paid”.');
  add(/\b(?:will|would|'ll|'d|to)\s+practice\b/i, 'In British English, the verb is usually spelled “practise”.');
  add(/\bgotten\b/i, 'In British English, “got” is often used instead of “gotten”.');
  add(/\bneighborhood\b/i, 'In British English, “neighbourhood” is the usual spelling.');
  add(/\bmovie\b/i, 'In British English, you can say “film”.');
  add(/\bapartment\b/i, 'British English: “flat” (not “apartment”).');
  const age = /\bat\s+(\d+|[a-z]+(?:-[a-z]+)?)\s+years?\s+old\b/i.exec(source);
  if (age) {
    const sentenceStart = Math.max(source.lastIndexOf('.', age.index), source.lastIndexOf('?', age.index), source.lastIndexOf('!', age.index)) + 1;
    const subjectText = source.slice(sentenceStart, age.index);
    const [subject, be] = /\b(?:she|sister|mother|mum|woman|girl)\b/i.test(subjectText) ? ['she', 'was']
      : /\b(?:he|brother|father|dad|man|boy)\b/i.test(subjectText) ? ['he', 'was'] : ['they', 'were'];
    tips.push(`More natural: “at the age of ${age[1]}” or “when ${subject} ${be} ${age[1]}”.`);
  }
  add(/\bon the weekend\b/i, 'In British English, you can say “at the weekend”.');
  add(/\bbook (?:a |the )?table before\b/i, 'For a table booking, you could say “book a table in advance”.');
  const targets = new Set((Array.isArray(targetWords) ? targetWords : []).map(x => String(x).toLowerCase()));
  if (targets.has('custom')) add(/\bhabit\b/i, 'A shared tradition can also be called a “custom”.');
  if (targets.has('local')) add(/\bregional\b/i, 'For food from the area, you could also say “local”.');
  return [...new Set(tips)].slice(0, 2);
}
