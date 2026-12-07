const BRITISH_WORD_REPLACEMENTS = [
  [/\bmoved houses\b/gi, 'moved house'],
  [/\bmove houses\b/gi, 'move house'],
  [/\bmoving houses\b/gi, 'moving house'],
  [/\bgotten\b/gi, 'got'],
  [/\brealized\b/gi, 'realised'],
  [/\brealizing\b/gi, 'realising'],
  [/\brealizes\b/gi, 'realises'],
  [/\brealize\b/gi, 'realise'],
  [/\borganized\b/gi, 'organised'],
  [/\borganizing\b/gi, 'organising'],
  [/\borganizes\b/gi, 'organises'],
  [/\borganize\b/gi, 'organise'],
  [/\bcolors\b/gi, 'colours'],
  [/\bcolor\b/gi, 'colour'],
  [/\bcolored\b/gi, 'coloured'],
  [/\bcoloring\b/gi, 'colouring'],
  [/\bfavorites\b/gi, 'favourites'],
  [/\bfavorite\b/gi, 'favourite'],
  [/\bneighbors\b/gi, 'neighbours'],
  [/\bneighbor\b/gi, 'neighbour'],
  [/\bneighborhoods\b/gi, 'neighbourhoods'],
  [/\bneighborhood\b/gi, 'neighbourhood'],
  [/\bcenters\b/gi, 'centres'],
  [/\bcenter\b/gi, 'centre'],
  [/\btheaters\b/gi, 'theatres'],
  [/\btheater\b/gi, 'theatre'],
  [/\btravelers\b/gi, 'travellers'],
  [/\btraveler\b/gi, 'traveller'],
  [/\btraveled\b/gi, 'travelled'],
  [/\btraveling\b/gi, 'travelling'],
  [/\bcanceled\b/gi, 'cancelled'],
  [/\bcanceling\b/gi, 'cancelling'],
  [/\bgray\b/gi, 'grey'],
];

function matchCase(source, replacement) {
  if (!source) return replacement;
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
  if (source[0] === source[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Convert common US-English forms in AI corrections to British English
 * (e.g. "moved houses" -> "moved house", "gotten" -> "got"; both "learnt"
 * and "learned" remain untouched).
 */
export function toBritishEnglish(text) {
  if (typeof text !== 'string' || !text.trim()) return String(text ?? '');
  let result = text;
  for (const [pattern, replacement] of BRITISH_WORD_REPLACEMENTS) {
    result = result.replace(pattern, (matched) => matchCase(matched, replacement));
  }
  return result;
}

/**
 * Generate equivalent British/natural accepted variants for a corrected sentence.
 * Used across Review card checking so valid variants (e.g. learnt/learned or
 * "I moved house" / "I moved" / "I moved home" / "I moved houses") pass.
 */
export function britishAcceptedVariants(promptSentence, correctedSentence) {
  const cleanPrompt = String(promptSentence ?? '').trim();
  const cleanCorrected = String(correctedSentence ?? '').trim();
  const variants = [];

  if (/\blearnt\b/i.test(cleanCorrected)) {
    variants.push(cleanCorrected.replace(/\blearnt\b/gi, (m) => matchCase(m, 'learned')));
  }
  if (/\blearned\b/i.test(cleanCorrected)) {
    variants.push(cleanCorrected.replace(/\blearned\b/gi, (m) => matchCase(m, 'learnt')));
  }

  const isChangeHouseCard = /\bchanged\s+(?:my|our|the)\s+house\b/i.test(cleanPrompt)
    || /\bmoved\s+houses?\b/i.test(cleanCorrected);
  if (isChangeHouseCard) {
    if (/^\s*I\s+changed\s+my\s+house[.!?]?\s*$/i.test(cleanPrompt) || /^\s*I\s+moved\s+houses?[.!?]?\s*$/i.test(cleanCorrected)) {
      variants.push('I moved house.', 'I moved.', 'I moved home.', 'I moved houses.');
    } else {
      variants.push(
        cleanCorrected.replace(/\bmoved\s+houses?\b/gi, (m) => matchCase(m, 'moved house')),
        cleanCorrected.replace(/\bmoved\s+houses?\b/gi, (m) => matchCase(m, 'moved')),
        cleanCorrected.replace(/\bmoved\s+houses?\b/gi, (m) => matchCase(m, 'moved home')),
        cleanCorrected.replace(/\bmoved\s+houses?\b/gi, (m) => matchCase(m, 'moved houses')),
      );
    }
  }

  return Array.from(new Set(variants.map((v) => v.trim()).filter(Boolean)));
}

const MOVE_HOUSE_REASON =
  'In English we say move house, not change my house. Careful: Spanish cambiar de casa = move house.';

/**
 * Normalise AI-generated Review cards across every week, Lab, and checkpoint so
 * they use British English, keep Spanish-interference notes where applicable,
 * and recognise natural accepted variants.
 */
export function normalizeAiReviewCard({ promptSentence, correctedSentence, explanation }) {
  const prompt = String(promptSentence ?? '').trim();
  const rawCorrected = String(correctedSentence ?? '').trim();
  const rawExplanation = String(explanation ?? '').trim();

  let canonicalCorrected = toBritishEnglish(rawCorrected);
  let canonicalExplanation = rawExplanation;

  const isChangeMyHouse = /^\s*I\s+changed\s+my\s+house[.!?]?\s*$/i.test(prompt)
    || (/\bchanged\s+my\s+house\b/i.test(prompt) && /\bmoved\s+houses?\b/i.test(rawCorrected));

  if (isChangeMyHouse) {
    if (/^\s*I\s+changed\s+my\s+house[.!?]?\s*$/i.test(prompt)) {
      canonicalCorrected = 'I moved house.';
    } else {
      canonicalCorrected = toBritishEnglish(rawCorrected);
    }
    canonicalExplanation = MOVE_HOUSE_REASON;
  } else if (
    /\bchanged\s+(?:my|our|their|his|her)\s+house\b/i.test(prompt)
    && /\bmoved\s+house\b/i.test(canonicalCorrected)
    && !/\bcambiar\b/i.test(canonicalExplanation)
  ) {
    canonicalExplanation = MOVE_HOUSE_REASON;
  } else if (
    /\bcamping\b/i.test(prompt)
    && /\bcampsite\b/i.test(canonicalCorrected)
    && !/\bspanish\b/i.test(canonicalExplanation)
  ) {
    canonicalExplanation = canonicalExplanation
      ? `${canonicalExplanation.replace(/[.!?]*$/, '.')} Careful: Spanish un camping = a campsite.`
      : 'Use "campsite" instead of "camping" as a noun. Careful: Spanish un camping = a campsite.';
  }

  return {
    correctedSentence: canonicalCorrected,
    explanation: canonicalExplanation,
    acceptedAnswers: britishAcceptedVariants(prompt, canonicalCorrected),
  };
}
