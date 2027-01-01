/**
 * Shared B1–B2 irregular past participles.
 *
 * Transcribed from the teacher-reviewed past-participles-b1-b2.txt list.
 * Task 8 (past-participle practice) and the Review/grammar feedback use this
 * same data, so a form is never accepted in one place and rejected in another.
 * British English: got (not gotten); learnt and learned are both accepted.
 *
 * @typedef {{ base: string, past: string, participle: string, ipa: string,
 *   group: 'AAA' | 'ABA' | 'iau' | 'ABB' | 'ABC', example: string }} PastParticiple
 */

/** @type {readonly PastParticiple[]} */
export const PAST_PARTICIPLES = Object.freeze([
  { base: "cut", past: "cut", participle: "cut", ipa: "/kʌt/", group: "AAA", example: "I've cut my finger on this paper." },
  { base: "put", past: "put", participle: "put", ipa: "/pʊt/", group: "AAA", example: "Have you put the milk back in the fridge?" },
  { base: "let", past: "let", participle: "let", ipa: "/let/", group: "AAA", example: "My parents have never let me drive their car." },
  { base: "hit", past: "hit", participle: "hit", ipa: "/hɪt/", group: "AAA", example: "The storm had hit the town before we arrived." },
  { base: "set", past: "set", participle: "set", ipa: "/set/", group: "AAA", example: "I've set my alarm for six o'clock." },
  { base: "cost", past: "cost", participle: "cost", ipa: "/kɒst/", group: "AAA", example: "The repairs have cost more than we expected." },
  { base: "shut", past: "shut", participle: "shut", ipa: "/ʃʌt/", group: "AAA", example: "The shop had shut by the time we got there." },
  { base: "hurt", past: "hurt", participle: "hurt", ipa: "/hɜːt/", group: "AAA", example: "She's hurt her knee playing football." },
  { base: "spread", past: "spread", participle: "spread", ipa: "/spred/", group: "AAA", example: "The news had spread quickly around the office." },
  { base: "read", past: "read", participle: "read", ipa: "/red/", group: "AAA", example: "I've read this book twice." },
  { base: "come", past: "came", participle: "come", ipa: "/kʌm/", group: "ABA", example: "Has the parcel come yet?" },
  { base: "become", past: "became", participle: "become", ipa: "/bɪˈkʌm/", group: "ABA", example: "Cycling has become very popular in Barcelona." },
  { base: "run", past: "ran", participle: "run", ipa: "/rʌn/", group: "ABA", example: "I've never run a marathon." },
  { base: "begin", past: "began", participle: "begun", ipa: "/bɪˈɡʌn/", group: "iau", example: "The film had already begun when we sat down." },
  { base: "drink", past: "drank", participle: "drunk", ipa: "/drʌŋk/", group: "iau", example: "I've drunk three coffees today." },
  { base: "ring", past: "rang", participle: "rung", ipa: "/rʌŋ/", group: "iau", example: "Has anyone rung the doctor?" },
  { base: "sing", past: "sang", participle: "sung", ipa: "/sʌŋ/", group: "iau", example: "She's sung in a choir since she was ten." },
  { base: "swim", past: "swam", participle: "swum", ipa: "/swʌm/", group: "iau", example: "I'd never swum in the sea before that holiday." },
  { base: "buy", past: "bought", participle: "bought", ipa: "/bɔːt/", group: "ABB", example: "We've bought tickets for the concert." },
  { base: "bring", past: "brought", participle: "brought", ipa: "/brɔːt/", group: "ABB", example: "Have you brought an umbrella?" },
  { base: "think", past: "thought", participle: "thought", ipa: "/θɔːt/", group: "ABB", example: "I've thought about your idea, and I like it." },
  { base: "teach", past: "taught", participle: "taught", ipa: "/tɔːt/", group: "ABB", example: "He's taught English for ten years." },
  { base: "catch", past: "caught", participle: "caught", ipa: "/kɔːt/", group: "ABB", example: "I've caught a cold." },
  { base: "fight", past: "fought", participle: "fought", ipa: "/fɔːt/", group: "ABB", example: "The two brothers had fought about money for years." },
  { base: "keep", past: "kept", participle: "kept", ipa: "/kept/", group: "ABB", example: "I've kept all your letters." },
  { base: "sleep", past: "slept", participle: "slept", ipa: "/slept/", group: "ABB", example: "I haven't slept well this week." },
  { base: "feel", past: "felt", participle: "felt", ipa: "/felt/", group: "ABB", example: "I've never felt so tired." },
  { base: "leave", past: "left", participle: "left", ipa: "/left/", group: "ABB", example: "The train had left when I got to the station." },
  { base: "meet", past: "met", participle: "met", ipa: "/met/", group: "ABB", example: "Have you met my sister?" },
  { base: "lose", past: "lost", participle: "lost", ipa: "/lɒst/", group: "ABB", example: "I've lost my keys again." },
  { base: "send", past: "sent", participle: "sent", ipa: "/sent/", group: "ABB", example: "I've sent you the report." },
  { base: "spend", past: "spent", participle: "spent", ipa: "/spent/", group: "ABB", example: "We've spent too much money this month." },
  { base: "build", past: "built", participle: "built", ipa: "/bɪlt/", group: "ABB", example: "They've built a new school near my flat." },
  { base: "lend", past: "lent", participle: "lent", ipa: "/lent/", group: "ABB", example: "I'd lent him my bike, so I had to walk." },
  { base: "make", past: "made", participle: "made", ipa: "/meɪd/", group: "ABB", example: "Have you made a decision yet?" },
  { base: "have", past: "had", participle: "had", ipa: "/hæd/", group: "ABB", example: "I've had this phone for three years." },
  { base: "hear", past: "heard", participle: "heard", ipa: "/hɜːd/", group: "ABB", example: "Have you heard the news?" },
  { base: "say", past: "said", participle: "said", ipa: "/sed/", group: "ABB", example: "Have I said something wrong?" },
  { base: "pay", past: "paid", participle: "paid", ipa: "/peɪd/", group: "ABB", example: "Have you paid the electricity bill?" },
  { base: "sell", past: "sold", participle: "sold", ipa: "/səʊld/", group: "ABB", example: "We've sold our old car." },
  { base: "tell", past: "told", participle: "told", ipa: "/təʊld/", group: "ABB", example: "Has she told you about her new job?" },
  { base: "find", past: "found", participle: "found", ipa: "/faʊnd/", group: "ABB", example: "I've finally found a flat I like." },
  { base: "hold", past: "held", participle: "held", ipa: "/held/", group: "ABB", example: "The company has held the meeting online this year." },
  { base: "stand", past: "stood", participle: "stood", ipa: "/stʊd/", group: "ABB", example: "We'd stood in the queue for an hour before it opened." },
  { base: "understand", past: "understood", participle: "understood", ipa: "/ˌʌndəˈstʊd/", group: "ABB", example: "I haven't understood the last question." },
  { base: "sit", past: "sat", participle: "sat", ipa: "/sæt/", group: "ABB", example: "I'd sat at my desk all day, so I went for a walk." },
  { base: "win", past: "won", participle: "won", ipa: "/wʌn/", group: "ABB", example: "Our team has won every match this season." },
  { base: "get", past: "got", participle: "got", ipa: "/ɡɒt/", group: "ABB", example: "Have you got any brothers or sisters? / She's got a new job." },
  { base: "mean", past: "meant", participle: "meant", ipa: "/ment/", group: "ABB", example: "I've always meant to learn the guitar." },
  { base: "learn", past: "learnt / learned", participle: "learnt / learned", ipa: "/lɜːnt/ /lɜːnd/", group: "ABB", example: "I've learnt a lot of new words this week." },
  { base: "be", past: "was / were", participle: "been", ipa: "/biːn/", group: "ABC", example: "Have you ever been to London?" },
  { base: "do", past: "did", participle: "done", ipa: "/dʌn/", group: "ABC", example: "Have you done your homework?" },
  { base: "go", past: "went", participle: "gone", ipa: "/ɡɒn/", group: "ABC", example: "He's gone to the shops. He'll be back soon." },
  { base: "see", past: "saw", participle: "seen", ipa: "/siːn/", group: "ABC", example: "I've never seen snow." },
  { base: "eat", past: "ate", participle: "eaten", ipa: "/ˈiːtn/", group: "ABC", example: "Have you eaten yet?" },
  { base: "take", past: "took", participle: "taken", ipa: "/ˈteɪkən/", group: "ABC", example: "It's taken me two hours to finish this." },
  { base: "give", past: "gave", participle: "given", ipa: "/ˈɡɪvn/", group: "ABC", example: "My teacher has given us a lot of homework." },
  { base: "know", past: "knew", participle: "known", ipa: "/nəʊn/", group: "ABC", example: "I'd known her for years before we worked together." },
  { base: "grow", past: "grew", participle: "grown", ipa: "/ɡrəʊn/", group: "ABC", example: "My little brother has grown a lot this year." },
  { base: "throw", past: "threw", participle: "thrown", ipa: "/θrəʊn/", group: "ABC", example: "Have you thrown away the old newspapers?" },
  { base: "write", past: "wrote", participle: "written", ipa: "/ˈrɪtn/", group: "ABC", example: "I've written three emails this morning." },
  { base: "drive", past: "drove", participle: "driven", ipa: "/ˈdrɪvn/", group: "ABC", example: "Have you ever driven on the left?" },
  { base: "ride", past: "rode", participle: "ridden", ipa: "/ˈrɪdn/", group: "ABC", example: "I'd never ridden a horse before that day." },
  { base: "rise", past: "rose", participle: "risen", ipa: "/ˈrɪzn/", group: "ABC", example: "Prices have risen a lot this year." },
  { base: "break", past: "broke", participle: "broken", ipa: "/ˈbrəʊkən/", group: "ABC", example: "I've broken my glasses." },
  { base: "choose", past: "chose", participle: "chosen", ipa: "/ˈtʃəʊzn/", group: "ABC", example: "Have you chosen a restaurant for Saturday?" },
  { base: "speak", past: "spoke", participle: "spoken", ipa: "/ˈspəʊkən/", group: "ABC", example: "I've spoken to the manager about the problem." },
  { base: "steal", past: "stole", participle: "stolen", ipa: "/ˈstəʊlən/", group: "ABC", example: "Someone has stolen my bike." },
  { base: "wake", past: "woke", participle: "woken", ipa: "/ˈwəʊkən/", group: "ABC", example: "The baby had woken up before I got home." },
  { base: "forget", past: "forgot", participle: "forgotten", ipa: "/fəˈɡɒtn/", group: "ABC", example: "I've forgotten his name." },
  { base: "fall", past: "fell", participle: "fallen", ipa: "/ˈfɔːlən/", group: "ABC", example: "The temperature has fallen below zero." },
  { base: "fly", past: "flew", participle: "flown", ipa: "/fləʊn/", group: "ABC", example: "I'd never flown before I moved to Spain." },
  { base: "wear", past: "wore", participle: "worn", ipa: "/wɔːn/", group: "ABC", example: "I've only worn these shoes once." },
  { base: "draw", past: "drew", participle: "drawn", ipa: "/drɔːn/", group: "ABC", example: "My daughter has drawn a picture of our cat." },
  { base: "show", past: "showed", participle: "shown", ipa: "/ʃəʊn/", group: "ABC", example: "Has he shown you his new flat?" },
  { base: "hide", past: "hid", participle: "hidden", ipa: "/ˈhɪdn/", group: "ABC", example: "Where have you hidden the presents?" },
  { base: "forgive", past: "forgave", participle: "forgiven", ipa: "/fəˈɡɪvn/", group: "ABC", example: "She's never forgiven him for forgetting her birthday." },
  { base: "beat", past: "beat", participle: "beaten", ipa: "/ˈbiːtn/", group: "ABC", example: "We've never beaten that team." },
  { base: "shake", past: "shook", participle: "shaken", ipa: "/ˈʃeɪkən/", group: "ABC", example: "Have you shaken the bottle?" },
  { base: "blow", past: "blew", participle: "blown", ipa: "/bləʊn/", group: "ABC", example: "The wind has blown the fence down." },
]);

/** Group names: a verb from the group, because "A–B–A" means nothing to a B1 learner. */
export const PARTICIPLE_GROUP_LABELS = Object.freeze({
  AAA: 'cut – cut – cut',
  ABA: 'come – came – come',
  iau: 'sing – sang – sung',
  ABB: 'buy – bought – bought',
  ABC: 'go – went – gone',
});

/** A second example, for a hint about the verb that names the group. */
const PARTICIPLE_GROUP_SECOND_EXAMPLES = Object.freeze({
  AAA: ['cut', 'put – put – put'],
  ABA: ['come', 'run – ran – run'],
  iau: ['sing', 'drink – drank – drunk'],
  ABB: ['buy', 'keep – kept – kept'],
  ABC: ['go', 'write – wrote – written'],
});

/** The group example for a hint about `base`; never the forms of `base` itself. */
export function participleGroupExample(group, base) {
  const [namesGroup, second] = PARTICIPLE_GROUP_SECOND_EXAMPLES[group] ?? [];
  return base === namesGroup ? second : PARTICIPLE_GROUP_LABELS[group];
}

/** The five pattern groups in the teacher list, in list order. */
export const PAST_PARTICIPLE_GROUPS = Object.freeze(['AAA', 'ABA', 'iau', 'ABB', 'ABC']);

/**
 * Validate a participle list against the teacher file's rules: every field
 * present, a known group, and no duplicate base verbs. Returns the problems
 * instead of throwing, so a test (or a future content import) can report all
 * of them at once. The shipped list is checked by
 * tests/unit/participle-practice.test.mjs.
 */
export function validatePastParticiples(list = PAST_PARTICIPLES) {
  const errors = [];
  if (!Array.isArray(list)) return { ok: false, errors: ['The participle list is not an array.'] };
  const seen = new Set();
  for (const [index, entry] of list.entries()) {
    const where = entry?.base ? `"${entry.base}"` : `row ${index + 1}`;
    for (const field of ['base', 'past', 'participle', 'ipa', 'group', 'example']) {
      if (typeof entry?.[field] !== 'string' || !entry[field].trim()) {
        errors.push(`${where}: missing ${field}.`);
      }
    }
    if (entry?.group && !PAST_PARTICIPLE_GROUPS.includes(entry.group)) {
      errors.push(`${where}: unknown group "${entry.group}".`);
    }
    if (entry?.ipa && !(entry.ipa.startsWith('/') && entry.ipa.endsWith('/'))) {
      errors.push(`${where}: IPA must start and end with "/".`);
    }
    const base = String(entry?.base ?? '').trim().toLowerCase();
    if (base) {
      if (seen.has(base)) errors.push(`${where}: duplicate base verb.`);
      seen.add(base);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Every spelling the teacher list accepts for one form field ("learnt / learned"). */
function splitForms(value) {
  return String(value ?? '').split(' / ').map((form) => form.trim()).filter(Boolean);
}

/** Accepted past-simple spellings for a verb ("was / were", "learnt / learned"). */
export function pastForms(entry) {
  return entry ? splitForms(entry.past) : [];
}

/**
 * Accepted past-participle spellings for a verb. British English: "got"
 * (never "gotten" — that earns the Nearly line instead), and "learnt" and
 * "learned" are both accepted. The teacher note for "show" also accepts
 * "showed" as a participle while teaching "shown", so it is accepted here
 * and nowhere else needs to know.
 */
export function acceptedParticipleForms(entryOrBase) {
  const entry = typeof entryOrBase === 'string' ? participleFor(entryOrBase) : entryOrBase;
  if (!entry) return [];
  const forms = splitForms(entry.participle);
  if (entry.base === 'show' && !forms.includes('showed')) forms.push('showed');
  return forms;
}

/**
 * The IPA for one accepted participle spelling. The list stores IPA in the
 * same " / "-separated order as the spellings ("learnt / learned" with
 * "/lɜːnt/ /lɜːnd/"), so the two line up by index; an accepted extra
 * spelling ("showed") uses the taught form's IPA slot.
 */
export function participleIpa(entry, form) {
  if (!entry) return null;
  const forms = splitForms(entry.participle);
  // IPA segments are each slash-wrapped and space-joined ("/lɜːnt/ /lɜːnd/").
  const ipas = String(entry.ipa).trim().split(/\s+/).filter(Boolean);
  const index = Math.max(0, forms.indexOf(String(form ?? '').trim().toLowerCase()));
  return ipas[Math.min(index, ipas.length - 1)] ?? ipas[0] ?? null;
}

const byBase = new Map(PAST_PARTICIPLES.map((entry) => [entry.base, entry]));
const byPast = new Map();
const byParticiple = new Map();
for (const entry of PAST_PARTICIPLES) {
  for (const form of entry.past.split(' / ')) if (!byPast.has(form)) byPast.set(form, entry);
  for (const form of entry.participle.split(' / ')) if (!byParticiple.has(form)) byParticiple.set(form, entry);
}

export function participleFor(base) {
  return byBase.get(String(base ?? '').trim().toLowerCase()) ?? null;
}

export function verbForPast(form) {
  return byPast.get(String(form ?? '').trim().toLowerCase()) ?? null;
}

export function verbForParticiple(form) {
  return byParticiple.get(String(form ?? '').trim().toLowerCase()) ?? null;
}

// These commonly describe a state after "be" rather than a clear passive.
const ADJECTIVAL_STATES = new Set(['tired', 'bored', 'excited', 'interested', 'relaxed']);

export function isAdjectivalState(form) {
  return ADJECTIVAL_STATES.has(String(form ?? '').trim().toLowerCase());
}

/** Recognise a participle conservatively, including the teacher's alternatives. */
export function isRecognisedPassiveParticiple(form) {
  const word = String(form ?? '').trim().toLowerCase();
  if (isAdjectivalState(word)) return false;
  if (verbForParticiple(word)) return true;
  const past = verbForPast(word);
  // The teacher explicitly accepts "showed" as well as "shown".
  if (past) return acceptedParticipleForms(past).includes(word);
  if (INVALID_REGULARISED_PARTICIPLES.has(word)) return false;
  return word.length > 3 && /ed$/u.test(word);
}

const PREFERRED_LIKE = Object.freeze({
  know: 'grow',
  grow: 'know',
  throw: 'grow',
  blow: 'grow',
});

/** Another verb from the same group, for the "Like:" feedback line. */
export function likeExample(entry) {
  if (!entry) return null;
  const preferred = PREFERRED_LIKE[entry.base];
  const other = (preferred && participleFor(preferred)) ||
    PAST_PARTICIPLES.find((candidate) => candidate.group === entry.group && candidate.base !== entry.base);
  return other ? `${other.base} → ${other.past} → ${other.participle}` : null;
}

/**
 * The learner-facing form box for a past or present perfect card.
 * The verb may be regular (not in the irregular list); then the three forms
 * are built from the supplied base and no IPA is invented.
 */
const DOUBLING_ING = new Set([
  'begin', 'chat', 'clap', 'cut', 'dig', 'drop', 'fit', 'forget', 'get', 'hit', 'hug',
  'jog', 'let', 'plan', 'prefer', 'put', 'quit', 'rub', 'run', 'set', 'shop', 'shut',
  'sit', 'stop', 'swim', 'travel', 'trim', 'win',
]);

/** Regular past simple / past participle spelling. */
export function regularPastForm(verb) {
  const base = String(verb ?? '').trim().toLowerCase();
  if (!base) return '';
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ied`;
  if (base.endsWith('e')) return `${base}d`;
  if (DOUBLING_ING.has(base)) return `${base}${base.at(-1)}ed`;
  return `${base}ed`;
}

// These regular spellings are not accepted participles for an irregular verb
// in the teacher list ("builded", "buyed"). Keep accepted variants such as
// "learned" and the teacher-approved "showed" out of this exclusion set.
const INVALID_REGULARISED_PARTICIPLES = new Set(PAST_PARTICIPLES.flatMap((entry) => {
  const regularForm = regularPastForm(entry.base);
  return acceptedParticipleForms(entry).includes(regularForm) ? [] : [regularForm];
}));

/** Regular -ing spelling, used by the present/past perfect continuous box. */
export function ingForm(verb) {
  const base = String(verb ?? '').trim().toLowerCase();
  if (!base) return '';
  if (base.endsWith('ie')) return `${base.slice(0, -2)}ying`;
  if (base.endsWith('e') && !['be', 'see', 'agree'].includes(base)) return `${base.slice(0, -1)}ing`;
  if (DOUBLING_ING.has(base)) return `${base}${base.at(-1)}ing`;
  return `${base}ing`;
}

/**
 * The learner-facing form box for a past or present perfect card.
 * `continuous` switches to have/has been + -ing. Regular verbs use the
 * supplied past/participle (or a regular -ed form); irregular forms and IPA
 * always come from the shared teacher list.
 */
export function perfectFormBox({
  verb,
  tense = 'past',
  continuous = false,
  regularPast,
  regularParticiple,
  ing,
}) {
  const entry = participleFor(verb);
  const base = entry?.base ?? String(verb ?? '').trim().toLowerCase();
  if (!base) return null;
  const regular = regularPastForm(base);
  const past = entry?.past ?? regularPast ?? regular;
  const participle = entry?.participle ?? regularParticiple ?? regular;
  const auxiliary = tense === 'present' ? 'have/has' : 'had';
  const firstParticiple = participle.split(' / ')[0];
  const forms = `${base} → ${past} → ${participle}`;
  const ingSpelling = ing ?? ingForm(base);
  const pattern = continuous ? `${auxiliary} been + -ing (doing)` : `${auxiliary} + past participle (done/gone)`;
  const subjectExample = continuous
    ? (tense === 'present'
      ? `I have been ${ingSpelling} / I've been ${ingSpelling}`
      : `I had been ${ingSpelling} / I'd been ${ingSpelling}`)
    : (tense === 'present'
      ? `I have ${firstParticiple} / I've ${firstParticiple}`
      : `I had ${firstParticiple} / I'd ${firstParticiple}`);
  const sayIt = continuous
    ? { written: tense === 'present' ? `I've been ${ingSpelling}` : `I'd been ${ingSpelling}`, ipa: tense === 'present' ? '/aɪv bɪn/' : '/aɪd bɪn/' }
    : entry
      ? {
          written: tense === 'present' ? `I've ${firstParticiple}` : `I'd ${firstParticiple}`,
          ipa: `${tense === 'present' ? '/aɪv' : '/aɪd'} ${(participleIpa(entry, firstParticiple) ?? entry.ipa).slice(1, -1)}/`,
        }
      : null;
  return {
    verb: base,
    tense,
    continuous,
    pattern,
    forms,
    example: subjectExample,
    line: `${pattern} · ${forms} · ${subjectExample}`,
    sayIt,
    like: likeExample(entry),
  };
}

/** "telled", "choosed", "hurted": a regular past made from an irregular verb. */
const OVER_REGULAR = new Map(PAST_PARTICIPLES.flatMap((entry) => {
  const made = regularPastForm(entry.base);
  return pastForms(entry).includes(made) || acceptedParticipleForms(entry).includes(made) ? [] : [[made, entry]];
}).filter(([form]) => !['bed', 'seed', 'costed', 'lied', 'shined', 'fitted'].includes(form)));
export function irregularVerbForOverRegularPast(form) {
  return OVER_REGULAR.get(String(form ?? '').trim().toLowerCase()) ?? null;
}
