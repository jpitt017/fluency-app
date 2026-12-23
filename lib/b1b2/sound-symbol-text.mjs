/**
 * How sound symbols inside feedback prose are shown (hotfix 41c · 4).
 *
 * Task 37 · L3 hid every /…/ run behind a tap-to-show toggle whose collapsed
 * label was the word "sound". In a sound tip that turned
 *   "Begin with a short /s/ sound … /sp/ as in speak"
 * into "Begin with a short sound sound … sound as in speak", and
 *   "-ed sounds like /d/" into "-ed sounds like sound".
 *
 * The rule now:
 *   - A plain-letter sound (/s/, /d/, /t/, /sp/) is already readable for a
 *     B1 learner, so it stays in the sentence as written.
 *   - A run with real phonetic symbols (/ɪd/, /ˈhæftə/) stays behind the
 *     toggle, but its collapsed label is a readable letter spelling in
 *     quotes ('id', 'HAF-tuh'), never a placeholder word. Tapping shows the
 *     symbols.
 *
 * Pure functions only, so the final rendered text can be unit-tested.
 */

/** One /…/ run (with its readable label) or the ordinary text around it. */
/** @typedef {{ text?: string, ipa?: string, label?: string }} IpaPart */

const PLAIN_SOUND = /^\/[a-z]{1,4}\/$/i;

/**
 * IPA symbols → the letters a B1 learner reads for them. Longest first. This is
 * the full respelling key; the Say it panel shows the part of it that it uses.
 */
export const LETTERS = [
  ['tʃ', 'ch'], ['dʒ', 'j'], ['eɪ', 'ay'], ['aɪ', 'eye'], ['ɔɪ', 'oy'], ['əʊ', 'oh'], ['aʊ', 'ow'], ['ɪə', 'eer'], ['eə', 'air'], ['ʊə', 'oor'],
  ['iː', 'ee'], ['uː', 'oo'], ['ɑː', 'ah'], ['ɔː', 'aw'], ['ɜː', 'ur'],
  ['ɪ', 'i'], ['æ', 'a'], ['ʌ', 'u'], ['ɒ', 'o'], ['ʊ', 'oo'], ['ə', 'uh'], ['e', 'e'],
  ['θ', 'th'], ['ð', 'th'], ['ʃ', 'sh'], ['ʒ', 'zh'], ['ŋ', 'ng'], ['ɡ', 'g'], ['j', 'y'],
];

/**
 * A readable letter spelling for a phonetic run: "/ɪd/" → "id",
 * "/ˈhæftə/" → "HAFtuh". Stress marks capitalise the stressed part.
 * @param {string} ipa
 */
export function readableSound(ipa) {
  const inner = String(ipa ?? '').replace(/^\/|\/$/g, '').trim();
  let out = '';
  let stressNext = false;
  for (let index = 0; index < inner.length;) {
    const char = inner[index];
    if (char === 'ˈ') { stressNext = true; index += 1; continue; }
    if (char === 'ˌ' || char === 'ː' || char === '.') { index += 1; continue; }
    const pair = LETTERS.find(([symbol]) => inner.startsWith(symbol, index));
    const piece = pair ? pair[1] : /[a-z]/i.test(char) ? char : '';
    index += pair ? pair[0].length : 1;
    if (stressNext && piece) {
      // The stressed part runs to the next vowel group's end; capitalising the
      // next two pieces is close enough for a B1 respelling.
      out += piece.toUpperCase();
      if (/[aeiouy]/i.test(piece)) stressNext = false;
    } else out += piece;
  }
  return out;
}

/**
 * Split prose on /…/ runs. Plain-letter sounds stay text; symbol runs come
 * back as `{ ipa, label }` so the view can show `label` until tapped.
 * @param {string} text
 * @returns {IpaPart[]}
 */
export function splitIpaRuns(text) {
  const source = String(text ?? '');
  /** @type {IpaPart[]} */
  const parts = [];
  let last = 0;
  let pending = '';
  for (const match of source.matchAll(/(?<![\p{L}\p{N}])\/[^/\n\s\d][^/\n\d]{0,59}\/(?![\p{L}\p{N}])/gu)) {
    const index = match.index ?? 0;
    pending += source.slice(last, index);
    last = index + match[0].length;
    if (PLAIN_SOUND.test(match[0])) { pending += match[0]; continue; }
    const label = readableSound(match[0]);
    if (!label) { pending += match[0]; continue; }
    if (pending) parts.push({ text: pending });
    pending = '';
    parts.push({ ipa: match[0], label: `'${label}'` });
  }
  pending += source.slice(last);
  if (pending) parts.push({ text: pending });
  return parts.length ? parts : [{ text: '' }];
}

/**
 * The text a learner reads before tapping anything — what the page shows.
 * @param {string} text
 */
export function visibleSoundText(text) {
  return splitIpaRuns(text).map((part) => (part.ipa === undefined ? part.text : part.label)).join('');
}

/**
 * A sound tip in the respelling key alone (task 49 · 7.42): no symbol in the
 * sentence, and none repeated after a respelling that already says it.
 * "a weak 'tuh' sound): /tə/." becomes "a weak 'tuh' sound).", and
 * "“to” is weak: /tə/." becomes "“to” is weak: 'tuh'.".
 * @param {string} text
 */
export function respelledSoundText(text) {
  const parts = splitIpaRuns(text);
  let out = '';
  for (const part of parts) {
    if (part.ipa === undefined) { out += part.text; continue; }
    // Already spelled out in quotes ("a weak 'tuh' sound: /tə/")? Say it once.
    const said = [...out.matchAll(/['‘“"]([A-Za-z-]+)['’”"]/g)].some(([, word]) => `'${word.replace(/-/g, '').toLowerCase()}'` === part.label.toLowerCase());
    if (said && out.endsWith(': ')) out = out.slice(0, -2);
    else out += part.label;
  }
  return out;
}

/** True when the tip has symbols worth a "Show sound symbols" button. */
export function hasSoundSymbols(text) {
  return splitIpaRuns(text).some((part) => part.ipa !== undefined);
}
