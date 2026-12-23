/**
 * Task 47 · item 6: a "fix" that only changes how a time, a number or a
 * US/British spelling is WRITTEN is not a learner error.
 *
 * Gemini is asked to write numbers and times as spoken and to use British
 * spelling, but it can still write "10:00", "8" or "neighbors". Whether the
 * learner said "ten o'clock" or "ten" cannot be known from the text, so the
 * feedback step must never turn a format difference into a correction:
 * `speakingCorrectionDropReason` drops such an edit as `format_only`.
 *
 * Only the writing form is ignored. "until to eight" → "until eight" still
 * removes a word, so it is still a real fix.
 *
 * Plain `.mjs` so unit tests import it with no build step.
 */

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const WORD_VALUE = new Map([...UNITS.map((word, value) => [word, value]), ...Object.entries(TENS), ['oh', 0], ['noon', 12], ['midday', 12]]);

/** US → British spellings the transcriber may write (word stems, lower case). */
const US_SPELLINGS = new Map([
  ['color', 'colour'], ['colors', 'colours'], ['colorful', 'colourful'], ['colored', 'coloured'],
  ['neighbor', 'neighbour'], ['neighbors', 'neighbours'], ['neighborhood', 'neighbourhood'], ['neighborhoods', 'neighbourhoods'], ['neighboring', 'neighbouring'],
  ['favorite', 'favourite'], ['favorites', 'favourites'], ['favor', 'favour'],
  ['honor', 'honour'], ['humor', 'humour'], ['honored', 'honoured'], ['labor', 'labour'], ['flavor', 'flavour'], ['flavors', 'flavours'],
  ['behavior', 'behaviour'], ['harbor', 'harbour'], ['rumor', 'rumour'],
  ['center', 'centre'], ['centers', 'centres'], ['theater', 'theatre'], ['theaters', 'theatres'],
  ['kilometer', 'kilometre'], ['kilometers', 'kilometres'], ['centimeter', 'centimetre'], ['centimeters', 'centimetres'],
  ['meter', 'metre'], ['meters', 'metres'], ['liter', 'litre'], ['liters', 'litres'], ['fiber', 'fibre'],
  ['traveled', 'travelled'], ['traveling', 'travelling'], ['traveler', 'traveller'], ['travelers', 'travellers'],
  ['canceled', 'cancelled'], ['canceling', 'cancelling'], ['modeling', 'modelling'], ['jewelry', 'jewellery'],
  ['catalog', 'catalogue'], ['dialog', 'dialogue'], ['defense', 'defence'], ['license', 'licence'],
  ['practicing', 'practising'], ['gray', 'grey'], ['mom', 'mum'], ['pajamas', 'pyjamas'], ['tire', 'tyre'], ['tires', 'tyres'],
  ['program', 'programme'], ['programs', 'programmes'], ['aluminum', 'aluminium'], ['cozy', 'cosy'],
]);

function britishWord(word) {
  if (US_SPELLINGS.has(word)) return US_SPELLINGS.get(word);
  // -ize / -yze verbs: realize → realise, organized → organised, analyze → analyse.
  const ize = /^([a-z]{3,})(iz|yz)(e|es|ed|ing|ation|ations)$/.exec(word);
  if (ize && !/^(?:siz|pri[sz]|seiz|capsiz|(?:re|down|over|out|super|under)siz)/.test(word)) return `${ize[1]}${ize[2] === 'iz' ? 'is' : 'ys'}${ize[3]}`;
  return word;
}

/** British only in some uses: "a computer program", "a parking meter",
 * "it tires me". The spelling stays there. */
function keepsSpelling(word, before) {
  if (/^programs?$/.test(word)) return /\b(?:computer|software|spreadsheet)\s+$/i.test(before);
  if (/^meters?$/.test(word)) return /\b(?:parking|gas|electricity|water|smart)\s+$/i.test(before);
  if (/^tires?$/.test(word)) return !/\b(?:a|an|the|my|our|his|her|their|new|old|flat|car|bike|front|back|two|four|winter)\s+$/i.test(before);
  return false;
}

/** A text in British spelling, keeping capitals. Two capitals together are a
 * name ("Rockefeller Center"), so its own spelling stays. */
export function britishSpelling(text) {
  const source = String(text ?? '');
  return source.replace(/\b[A-Za-z]{4,}\b|\b[Mm]om\b/g, (word, offset) => {
    const lower = word.toLowerCase(), before = source.slice(0, offset);
    const british = britishWord(lower);
    if (british === lower || keepsSpelling(lower, before) || /^[A-Z]/.test(word) && /\b(?!I\b)[A-Z][A-Za-z]*\s+$/.test(before)) return word;
    if (word === word.toUpperCase()) return british.toUpperCase();
    return /^[A-Z]/.test(word) ? british[0].toUpperCase() + british.slice(1) : british;
  });
}

function tokens(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\bo'?\s?clock\b/g, ' oclock ')
    .replace(/\b([ap])\.\s?m\b\.?/g, '$1m')
    .replace(/\b(\d{1,2})[:.](\d{2})\b/g, ' $1:$2 ')
    .replace(/(\d)\s*(a\.?m\.?|p\.?m\.?)(?=\s|$|[,.!?])/g, '$1 $2')
    .replace(/\b(\w+)-(\w+)\b/g, (match, left, right) => (TENS[left] !== undefined && WORD_VALUE.has(right) ? `${left} ${right}` : match))
    .match(/\d{1,2}:\d{2}|[a-z0-9']+/g) ?? [];
}

/** Number words → digits ("twenty five" → 25); digits stay. */
function numbersAsDigits(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const word = list[i];
    if (/^\d+$/.test(word)) { out.push(String(Number(word))); continue; }
    if (TENS[word] !== undefined && i + 1 < list.length && (WORD_VALUE.get(list[i + 1]) ?? 99) < 10 && list[i + 1] !== 'oh' && list[i + 1] !== 'zero') {
      out.push(String(TENS[word] + WORD_VALUE.get(list[i + 1])));
      i += 1;
      continue;
    }
    if (WORD_VALUE.has(word) && word !== 'oh') { out.push(String(WORD_VALUE.get(word))); continue; }
    out.push(word);
  }
  return out;
}

/** Times → `H:MM`; a whole hour stays a bare number ("ten o'clock" = "10:00" = "ten"). */
function canonicalTimes(list) {
  const out = [];
  const isHour = (value) => /^\d+$/.test(value) && Number(value) >= 0 && Number(value) <= 24;
  const time = (hour, minute) => (minute === 0 ? String(Number(hour)) : `${Number(hour)}:${String(minute).padStart(2, '0')}`);
  for (let i = 0; i < list.length; i += 1) {
    const [a, b, c] = [list[i], list[i + 1], list[i + 2]];
    if (/^\d{1,2}:\d{2}$/.test(a)) {
      const [h, m] = a.split(':').map(Number);
      out.push(time(h, m));
      if (b === 'oclock') i += 1;
      continue;
    }
    if (isHour(a) && b === 'oclock') { out.push(time(a, 0)); i += 1; continue; }
    if (a === 'half' && b === 'past' && isHour(c)) { out.push(time(c, 30)); i += 2; continue; }
    if (a === 'quarter' && b === 'past' && isHour(c)) { out.push(time(c, 15)); i += 2; continue; }
    if (a === 'quarter' && b === 'to' && isHour(c)) { out.push(time((Number(c) + 23) % 24 || 24, 45)); i += 2; continue; }
    // "ten thirty", "eight oh five"
    if (isHour(a) && Number(a) >= 1 && Number(a) <= 12 && b === 'oh' && /^\d$/.test(c ?? '')) { out.push(time(a, Number(c))); i += 2; continue; }
    if (isHour(a) && Number(a) >= 1 && Number(a) <= 12 && /^\d+$/.test(b ?? '') && Number(b) >= 10 && Number(b) <= 59) { out.push(time(a, Number(b))); i += 1; continue; }
    if (a === 'oclock') continue;
    out.push(a);
  }
  return out;
}

/** The learner's words with writing-only differences removed. */
export function formatCanonical(text) {
  return canonicalTimes(numbersAsDigits(tokens(text).map(britishWord))).join(' ');
}

/**
 * True when `before` → `after` changes only how a time, a number or a
 * US/British spelling is written (or only punctuation and case).
 */
export function isFormatOnlyChange(before, after) {
  const left = String(before ?? '').trim();
  const right = String(after ?? '').trim();
  if (!left || !right) return false;
  return formatCanonical(left) === formatCanonical(right);
}

/** The model sometimes marks its change ("in *on* this", "**on**"). The marks
 * are not part of the sentence: they hide the word from the guards and a
 * learner would read them. Marks the learner wrote are kept. */
export function withoutEmphasis(corrected, original = '') {
  const text = String(corrected ?? '');
  if (/[*]/.test(String(original ?? ''))) return text;
  return text.replace(/(\*{1,3})(?=\S)([^*\n]*[^*\s])\1/g, '$2').replaceAll('**', '');
}
