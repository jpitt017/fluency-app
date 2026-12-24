/**
 * "used" has two sounds:
 *
 *   /ˈjuːst/  I used to live here. I'm used to living here. I got used to it.
 *   /ˈjuːzd/  I used a map. The hall is used to hold concerts.
 *
 * A wrong tip is worse than no tip, so anything the text does not make clear
 * ("the tools I used to build it", "a machine used to cut paper") gives null.
 */
const HABIT = 'ˈjuːst';
const NORMAL_VERB = 'ˈjuːzd';

const set = (words) => new Set(words.split(/\s+/));

const PASSIVE_BE = set("is are was were been be being isn't aren't wasn't weren't");
const BE = set("am i'm ain't " + [...PASSIVE_BE].join(' '));
const GET = set('get gets getting got gotten become becomes becoming became');
const PEOPLE_PRONOUNS = set('i you he she we');
const PRONOUNS = set('i you he she it we they there who everyone everybody');
const PEOPLE = set('people parents mum mother dad father brother brothers sister sisters friend friends family grandparents grandmother grandfather grandma grandpa children kids husband wife partner cousin cousins uncle aunt son daughter neighbour neighbours boss teacher teachers girlfriend boyfriend colleagues');
const BEFORE_PERSON = set('my your his her our their the a some most many all old older young younger best little');
/** After one of these a new clause starts, so "I" is not in "the knife I used to …". */
const CLAUSE_START = set("and but or so because when where while if as than although though how why did didn't since before after until usually sometimes then now ago past child kid young younger little small childhood teenager think remember");
/** "the house I used to live in" can only be the old habit or state. */
const STATE = set('be live love like hate believe');
const NOMINAL = set('a an the this that these those my your his her its our their it them him us me you being something anything nothing everything someone everyone people so such');
const ING_BASE_VERBS = set('bring sing ring swing spring string');
/** Verbs that are not also a noun without "a" or "the". "I am used to work" could be either. */
const BASE_VERBS = set('add attract be bring build buy carry catch celebrate choose clean collect connect cook cover create cut decide deliver describe do draw eat encourage entertain explain express feed fill find fix get give go grow have hold identify improve include increase inform introduce keep learn let lift make measure move open organise pay persuade power prepare prevent produce promote protect provide put raise reach reduce remember remove repair replace run save say see sell send serve show sing solve speak start stop store take teach tell treat understand warm warn wash watch wear welcome write');
const NOT_A_VERB = set('of in on at for with from by and or but because when i we they he she who which what there');

const isAdverb = (word) => /ly$/.test(word) && word !== 'family' || set("not never always often also still just even now only already quite so more once").has(word);
const isIng = (word) => /[a-z]{2,}ing$/.test(word) && !ING_BASE_VERBS.has(word);
const isNominal = (word) => NOMINAL.has(word) || isIng(word);

/** The word at `index`, or the next one in that direction that is not an adverb. */
function skipAdverbs(words, index, step) {
  let at = index;
  while (words[at] && isAdverb(words[at])) at += step;
  return at;
}

/** Where the subject that ends at `index` begins, or -1 when it is not a clear one. */
function subjectStart(words, index) {
  if (PRONOUNS.has(words[index])) return index;
  if (!PEOPLE.has(words[index])) return -1;
  let start = index;
  while (BEFORE_PERSON.has(words[start - 1])) start -= 1;
  return start;
}

function soundAt(words, index) {
  if (words[index + 1] !== 'to') return NORMAL_VERB;
  const next = words[skipAdverbs(words, index + 2, 1)];
  if (!next || next === '|') return null;
  const at = skipAdverbs(words, index - 1, -1);
  const before = words[at] ?? '|';
  const contracted = /[a-z]'(s|re)$/.test(before);

  if (GET.has(before)) return isNominal(next) ? HABIT : null;
  if (BE.has(before) || contracted) {
    if (next === 'its') return null; // "It wasn't used to its full potential."
    if (isNominal(next)) return HABIT;
    // "I was used to wake up early" is a mistake for "waking", not a passive.
    const subject = contracted ? before.replace(/'.*/, '') : words[skipAdverbs(words, at - 1, -1)];
    const passive = (PASSIVE_BE.has(before) || contracted) && !PEOPLE_PRONOUNS.has(subject) && !PEOPLE.has(subject);
    return passive && BASE_VERBS.has(next) ? NORMAL_VERB : null;
  }

  const start = subjectStart(words, at);
  if (isNominal(next)) {
    // "Are you used to living here?"
    return start > 0 && BE.has(words[start - 1]) && next !== 'its' ? HABIT : null;
  }
  if (NOT_A_VERB.has(next) || /ed$/.test(next) && next !== 'need' && next !== 'feed') return null;
  if (STATE.has(next)) return before === '|' ? null : HABIT;
  if (start < 0) return null;
  const lead = words[start - 1] ?? '|';
  return before === 'who' || before === 'there' || lead === '|' || CLAUSE_START.has(lead) || isAdverb(lead) ? HABIT : null;
}

/**
 * British IPA for "used" in this text, or null when the text does not show which
 * sound it is, or holds both.
 */
export function usedIpa(text) {
  const words = String(text ?? '').toLowerCase().replace(/[’]/g, "'").replace(/[^a-z'\s-]+/g, ' | ').match(/[a-z][a-z'-]*|\|/g) ?? [];
  const sounds = new Set(words.flatMap((word, index) => (word === 'used' ? [soundAt(words, index)] : [])));
  return sounds.size === 1 ? [...sounds][0] : null;
}
