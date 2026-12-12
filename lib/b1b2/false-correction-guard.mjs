/** Meaning protection is intentionally evidence-based, not a POS guesser.
 * Without evidence that the source is grammatical, leave the proposal to the
 * existing grammar, spelling and collocation validators. */
const tokenize = value => String(value ?? '').toLowerCase().replace(/[’]/g, "'").match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
function hunks(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const changes = []; let i = 0, j = 0, change = null;
  const flush = () => { if (change) changes.push(change); change = null; };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); i++; j++; continue; }
    change ??= { removed: [], added: [] };
    if (j < b.length && (i === a.length || dp[i][j + 1] > dp[i + 1][j])) change.added.push(b[j++]);
    else if (i < a.length) change.removed.push(a[i++]);
  }
  flush(); return changes;
}
export function falseCorrectionReason(before, after, context = '') {
  const left = String(before ?? '').toLowerCase().replace(/[’]/g, "'");
  const right = String(after ?? '').toLowerCase().replace(/[’]/g, "'");
  const surrounding = String(context || before).toLowerCase();
  // These complete constructions are already grammatical; deleting 'for'
  // changes when the rest happens rather than correcting grammar.
  if (/\brelax for tomorrow\b/.test(surrounding) && /\brelax for\b/.test(left) && /\brelax\b/.test(right) && !/\brelax for\b/.test(right)) return 'meaning_changed';
  // 'Partway' is a real word; 'partly' is not a spelling correction.
  if (/\bpartway\b/.test(left) && /\bpartly\b/.test(right) && !/\bpartway\b/.test(right)) return 'meaning_changed';
  // Exact times and deadlines differ; a model explanation cannot justify
  // changing a learner's agreed time into a deadline.
  if (/\bfinish at\b/.test(left) && /\bfinish by\b/.test(right) && /\b(?:\d{1,2}|eleven|ten|nine)\b/.test(surrounding)) return 'meaning_changed';
  // Substituting a pronoun in an already coherent causal claim can change
  // its referent; it is not necessary to repair a spoken contraction.
  if (/\bcause it does\b/.test(left) && /\bbecause they do\b/.test(right) && /\bcause it does make sense\b/.test(surrounding)) return 'meaning_changed';
  // Aspectual verbs (beginning, stopping, continuing or finishing an action)
  // convey event structure and may not be silently removed in a rewrite.
  const aspectFamilies = [
    /\b(?:start|starts|started|starting|begin|begins|began|begun|beginning)\b/,
    /\b(?:stop|stops|stopped|stopping|cease|ceases|ceased|ceasing|finish|finishes|finished|finishing|end|ends|ended|ending)\b/,
    /\b(?:continue|continues|continued|continuing)\b/,
  ];
  if (aspectFamilies.some(family => family.test(left) && !family.test(right))) return 'meaning_changed';
  // Both complements are already grammatical after start/begin/continue;
  // changing their form is an optional rewrite, even alongside a real fix.
  if (/\b(?:start|starts|started|begin|begins|began|continue|continues|continued)\s+\w+ing\b/.test(left)
      && /\b(?:start|starts|started|begin|begins|began|continue|continues|continued)\s+to\s+\w+\b/.test(right)) return 'meaning_changed';
  // Do not intensify an ungrammatical double comparative: "more better"
  // warrants "better", not "much better" (which asserts a larger degree).
  if (/\bmore\s+(?:better|worse)\b/.test(left) && /\bmuch\s+(?:better|worse)\b/.test(right)) return 'meaning_changed';
  // A capitalised name occurring away from a sentence boundary is learner
  // data, not a spelling mistake to replace with a different entity.
  const rawContext = String(context || before);
  const rawBefore = String(before ?? '');
  for (const match of rawContext.matchAll(/\b[A-Z][a-z]{2,}\b/g)) {
    const prefix = rawContext.slice(0, match.index).trimEnd();
    if (!prefix || /[.!?]$/.test(prefix)) continue;
    const suffix = rawContext.slice(match.index + match[0].length);
    if (!/^\s+(?:neighbou?rhood|district|street|city|town|village|park|river|mountain)\b/i.test(suffix) && !/\b(?:called|named)\s+$/.test(rawContext.slice(0, match.index))) continue;
    const name = match[0];
    if (new RegExp(`\\b${name}\\b`).test(rawBefore)
      && !new RegExp(`\\b${name}\\b`, 'i').test(String(after ?? ''))) return 'meaning_changed';
  }
  // Modality changes certainty rather than repairing a form.
  if (/\bhas\b/.test(left) && /\bmay\s+have\b/.test(right) && !/\bmay\s+have\b/.test(left)) return 'meaning_changed';
  const functionWords = new Set('a an the i me my we our you your he she it they their this that these those is am are was were be been being have has had do does did will would can could should must may might to of in on at for from with and or but if when than as by not no into up who which where'.split(' '));
  for (const { removed, added } of hunks(tokenize(left), tokenize(right))) {
    // These replacements alter a valid content lemma, not a listed collocation,
    // spelling, agreement, or inflection. Other cases remain with the existing
    // validators: we cannot infer grammatical fit from category labels alone.
    if (removed.includes('job') && /\b(?:a|an|the|my|your|our|their|his|her|shared|new|old|current)\s+(?:[a-z]+\s+){0,2}job\b|\bjob\s+(?:is|was|has|seems)\b/.test(surrounding)
      && !added.some(word => word === 'job' || word === 'jobs') && added.some(word => !functionWords.has(word))
      || removed.includes('day') && added.join(' ').includes('last minute')
      || removed.includes('late') && added.includes('delayed')) return 'content_lemma_changed';
    if (removed.includes('areas') && added.includes('area')
      && (/\bone of the\b[^.!?]*\bareas\b/.test(surrounding)
        || /\bareas\s+(?:are|were|have)\b/.test(surrounding))) return 'plural_to_singular';
  }
  return null;
}

/** Correct English and dialect choices belong in task tips, not Better. This
 * is separate from the meaning guard: e.g. practise is the same lemma. */
export function taskTipOnlyReason(before, after, context = '') {
  const left = String(before ?? '').toLowerCase().replace(/[’]/g, "'");
  const right = String(after ?? '').toLowerCase().replace(/[’]/g, "'");
  const surroundings = String(context || before).toLowerCase();
  // Both article choices are grammatical for seasons in standard English.
  if (/\bin (?:spring|summer|autumn|fall|winter)\b/.test(surroundings)
      && /\b(spring|summer|autumn|fall|winter)\b/.test(left)
      && /\bthe (?:spring|summer|autumn|fall|winter)\b/.test(right) && !/\bthe (?:spring|summer|autumn|fall|winter)\b/.test(left)) return 'task_tip_only';
  // A bare duration is grammatical; adding "for" is optional, not a fix.
  if (/\b(?:practice|practise|work|study|exercise|train|sleep|wait)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:minutes?|hours?|days?|weeks?)\b/.test(left)
      && /\bfor\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:minutes?|hours?|days?|weeks?)\b/.test(right)) return 'task_tip_only';
  if (/\bbook (?:a |the )?table before\b/.test(surroundings) && /\bbefore\b/.test(left) && /\b(?:in advance|beforehand)\b/.test(right)) return 'task_tip_only';
  if (/\bprevent anyone getting injured\b/.test(left) && /\bprevent anyone from getting injured\b/.test(right)) return 'task_tip_only';
  if (/\bon a weekend\b/.test(left) && /\bon weekends\b/.test(right)) return 'task_tip_only';
  if (/\bdon't like the stress\b/.test(left) && /\bdon't like stress\b/.test(right)) return 'task_tip_only';
  if (/\bon the weekend\b/.test(surroundings) && /\bon\b/.test(left) && /\bat\b/.test(right) && !/\bon\b/.test(right)) return 'task_tip_only';
  if (/\blike\b/.test(left) && /\bsuch as\b/.test(right) && !/\blike\b/.test(right)) return 'task_tip_only';
  if (/\btake a rest\b/.test(left) && /\brest\b/.test(right) && !/\btake a rest\b/.test(right)) return 'task_tip_only';
  if (/\bi already paid\b/.test(left) && /\b(?:i've|i have) already paid\b/.test(right)
    || /\bi meet\b/.test(left) && /\b(?:i'm|i am) meeting\b/.test(right)
    || /\bi (?:take a rest|stay home)\b/.test(left) && /\b(?:i'll|i will) (?:take a rest|stay home)\b/.test(right)
    || /\bon the weekend\b/.test(left) && /\bat the weekend\b/.test(right)
    || /\bbook (?:a |the )?table before\b/.test(left) && /\bin advance\b/.test(right)) return 'task_tip_only';
  const pairs = [['movie','film'], ['movies','films'], ['neighborhood','neighbourhood'], ['neighborhoods','neighbourhoods'], ['practice','practise'], ['practices','practises'], ['practicing','practising'], ['regional','local'], ['habit','custom'], ['gotten','got']];
  for (const [from, to] of pairs) if (new RegExp(`\\b${from}\\b`).test(left) && new RegExp(`\\b${to}\\b`).test(right) && !new RegExp(`\\b${from}\\b`).test(right)) return 'task_tip_only';
  return null;
}

/** Before partial alignment, undo an optional dialect/word choice so that an
 * adjacent genuine error can still be checked independently. */
export function withoutOptionalWordChoices(before, after) {
  let text = String(after ?? '');
  if (/\bprevent anyone getting injured\b/i.test(String(before ?? ''))) text = text.replace(/\bprevent anyone from getting injured\b/gi, 'prevent anyone getting injured');
  if (/\bon a weekend\b/i.test(String(before ?? ''))) text = text.replace(/\bon weekends\b/gi, 'on a weekend');
  if (/\bdon't like the stress\b/i.test(String(before ?? ''))) text = text.replace(/\bdon't like stress\b/gi, "don't like the stress");
  if (/\bon the weekend\b/i.test(String(before ?? ''))) text = text.replace(/\bat the weekend\b/gi, 'on the weekend');
  if (/\blike\b/i.test(String(before ?? '')) && /\bsuch as\b/i.test(text)) text = text.replace(/\bsuch as\b/gi, 'like');
  for (const [from, to] of [['practice','practise'], ['practices','practises'], ['practicing','practising'], ['neighborhood','neighbourhood'], ['movie','film'], ['regional','local'], ['habit','custom'], ['gotten','got']]) {
    if (new RegExp(`\\b${from}\\b`, 'i').test(String(before ?? '')) && !new RegExp(`\\b${from}\\b`, 'i').test(text)) {
      text = text.replace(new RegExp(`\\b${to}\\b`, 'gi'), from);
    }
  }
  return text;
}
