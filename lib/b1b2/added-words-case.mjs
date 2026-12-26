/**
 * "A strange message." → "It is a strange message.", not "It is A strange…".
 * When a correction puts words before the first word of a sentence, that word
 * gets a small letter. A name keeps its capital, and so does every word that
 * may be a name: only words that are surely ordinary change.
 */
import coreWords from './b1b2-wordlist.json' with { type: 'json' };

const GRAMMAR_WORDS = new Set(('a an the this that these those my your his her its our their some any many much most more few several all both each every no another other such '
  + 'he she it we you they there here who what which when where why how whose if because although while since as so but and or not then now today tomorrow yesterday tonight '
  + "in on at by for from to with without of about after before during under over near next behind between into through is are was were am be been being has have had do does did isn't aren't wasn't weren't hasn't haven't hadn't don't doesn't didn't "
  + "must can could should would might mustn't can't cannot couldn't shouldn't wouldn't won't one two three four five six seven eight nine ten first last also only just very too maybe perhaps").split(' '));
/** Days, months, languages, places, titles, brands and first names that are also words. */
const MAY_BE_A_NAME = new Set(('monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december spring summer autumn winter christmas easter halloween '
  + 'english british spanish irish scottish welsh french german italian greek dutch danish polish european american asian african olympic catholic christian muslim jewish '
  + 'london barcelona madrid europe america africa asia england britain spain france germany italy ireland scotland wales china turkey jersey reading bath nice cork sandwich west east north south '
  + 'will mark rose hope bill rob art guy penny king queen grant drew major grace faith joy lily daisy iris ivy holly jasmine ruby pearl amber crystal dawn eve jack frank nick pat sue bob ray dean harry jean max miles peter robin sandy victor chase hunter carter mason cooper parker taylor baker cook angel gene rich dick jim tom ben sam dan ted tony terry carol gale gay lane lee lance miller page pierce porter potter reed rusty skip sky star stone storm tiger wade ward warren wood woody young black brown green white gray grey gold silver field hill ford forest bush church bishop pope prince princess duke long short small little sharp strong swift power price love moon west winter summer '
  + 'banks woods brooks rivers hills waters stones fields parks bridges wells mills rolls matthews roads waves hearts kings queens giants stars '
  + 'mum dad mother father mummy daddy grandma grandpa granny aunt uncle doctor teacher professor sir madam miss lady lord president captain chef coach boss god internet web earth sun mars mercury '
  + 'apple amazon orange shell target boots gap next visa windows word excel teams zoom discord slack signal steam threads telegram python java times guardian independent metro mirror friends frozen').split(/\s+/));
const CORE = new Set(coreWords.map((word) => String(word).toLowerCase()));
const plain = (value) => String(value ?? '').replace(/[’‘]/g, "'");

/**
 * True when a capital at the start of a sentence is there only because of its place.
 * @param {string} word @param {string} next the text after it @param {string} text the learner's text
 */
function isOrdinaryWord(word, next, text) {
  if (!/^\p{Lu}[\p{Ll}']*$/u.test(word) || /^I(?:'|$)/.test(word)) return false;
  const small = word.toLowerCase();
  // "Will be late": a modal. "Will is late" and "May is a nice month": names.
  if (/^(?:will|may)$/.test(small)) return /^\s+(?:not\s+)?be\b/.test(next);
  if (MAY_BE_A_NAME.has(small)) return false;
  if (GRAMMAR_WORDS.has(small)) return true;
  // "Big Ben", "New York": a capital after it makes one name of the two words.
  if (/^\s+(?!I\b)\p{Lu}/u.test(next)) return false;
  const known = CORE.has(small) || (small.endsWith('s') && CORE.has(small.slice(0, -1)) && !MAY_BE_A_NAME.has(small.slice(0, -1)));
  return known || new RegExp(`(?<![\\p{L}'])${small}(?![\\p{L}'])`, 'u').test(text);
}

/**
 * The correction with a small letter where the sentence no longer starts.
 * Nothing but one capital letter can change.
 *
 * @param {string} before the learner's words
 * @param {string} after the correction
 * @param {string} text the learner's whole text
 * @param {number|null} [at] where `before` starts in the text
 */
export function lowerAfterAddedWords(before, after, text = before, at = null) {
  const own = plain(before), source = plain(text);
  const place = Number.isInteger(at) ? Number(at) : source.indexOf(own);
  let out = String(after ?? '');
  if (place < 0) return out;
  for (const m of own.matchAll(/[\p{L}]+(?:'[\p{L}]+)*/gu)) {
    const lead = source.slice(0, place) + own.slice(0, m.index);
    // Only the first word of a sentence or a line.
    if (!/(?:^|[.!?]["')]?\s|\n)\s*$/.test(lead)) continue;
    if (!isOrdinaryWord(m[0], own.slice((m.index ?? 0) + m[0].length) || source.slice(place + own.length), source)) continue;
    const same = [...plain(out).matchAll(new RegExp(`(?<![\\p{L}'])${m[0]}(?![\\p{L}'])`, 'gu'))];
    if (same.length !== 1) continue;
    const start = same[0].index ?? 0, front = plain(out).slice(0, start);
    // Words stand before it now, in the same sentence.
    if (/[\p{L}\p{N}]/u.test(front) && /[\p{L}\p{N},;]\s+$/u.test(front)) out = out.slice(0, start) + out[start].toLowerCase() + out.slice(start + 1);
  }
  return out;
}
