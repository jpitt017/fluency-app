/**
 * Task 50: a time that belongs to a noun does not date the verbs around it.
 *
 * "Thank you for your help last week. There are two questions I want to ask."
 * is correct: last week says which help, not when the questions are. The same
 * is true of "I have been thinking about our conversation last weekend".
 *
 * Narrow on purpose. The noun phrase must follow words that make it a topic
 * (thanks for, thinking about, photos of, since), so "I go to the party last
 * night", "we talk about our trip last week" and "we have our exam yesterday"
 * are still mistakes. No imports: the rules and the guards both use it.
 */
const TIME = "(?:yesterday(?:\\s+(?:morning|afternoon|evening))?|last\\s+(?:night|week|weekend|month|year|time|spring|summer|autumn|fall|winter|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:a|an|one|two|three|four|five|six|seven|ten|\\d+|a few)\\s+(?:days?|weeks?|months?|years?)\\s+ago)\\b(?!['’])";
// A subject between the topic and the time has a verb of its own, and the time
// dates that verb: "Thanks for the flowers you give me yesterday".
const WORD = "(?!(?:i|you|he|she|it|we|they|who|that|which|when|because|and|but|so)\\b)[a-z][a-z'’-]*";
const THANKS = "\\b(?:thanks|thank\\s+you|grateful(?:\\s+to\\s+you)?|sorry|apologi[sz]e)(?:\\s+(?:very\\s+much|so\\s+much|a\\s+lot|again))?\\s+for\\s+(?:me\\s+)?";
const TOPIC = "\\b(?:(?:thinking|talking|writing|asking|telling|worrying|worried|happy|sad|angry|sorry|excited|nervous|pleased|questions?|news|information|something|story|stories|more)\\s+about|(?:photos?|pictures?|videos?|notes|memories)\\s+(?:of|from)|(?:reply|answer|response)\\s+to|since)\\s+(?:my|your|our|his|her|their|the|this|that)\\s+";
const NOUN = '(?:help|support|advice|e-?mails?|messages?|letters?|calls?|conversations?|chats?|talks?|discussions?|meetings?|visits?|trips?|holidays?|lessons?|class|classes|part(?:y|ies)|dinners?|lunch|concerts?|exams?|interviews?|presentations?|invitations?|repl(?:y|ies)|answers?|feedback|reports?|weddings?|games?|match|matches|events?|sessions?|workshops?|walks?|accident|storm|fire)';

const OWNED = [
  new RegExp(`(${THANKS}(?:${WORD}\\s+){1,7}?)(${TIME})`, 'gi'),
  new RegExp(`(${TOPIC}(?:${WORD}\\s+){0,2}?${NOUN}\\s+(?:(?:with|from|at|in)\\s+(?:${WORD}\\s+){1,3}?)?)(${TIME})`, 'gi'),
];

/** Where the times that belong to a noun stand: [start, end] pairs. */
export function nounTimeSpans(text) {
  const source = String(text ?? '');
  return OWNED.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => [m.index + m[1].length, m.index + m[0].length]));
}

/** The same text, with those times made unreadable. Every place stays the same. */
export function withoutNounTimes(text) {
  let source = String(text ?? '');
  for (const [start, end] of nounTimeSpans(source)) source = source.slice(0, start) + source.slice(start, end).replace(/\S/g, '~') + source.slice(end);
  return source;
}
