/**
 * Words a learner could tap in Weeks 1–4, for the saved-word prompt (task 49 ·
 * 6.2). `cards` lists the dictionary forms that are right; the first is the
 * sample answer, with `kind`, `meaning` and `es`. The sentences come from the course texts.
 */
import { textTokens } from '../../lib/curriculum/word-text.mjs';

export const SAVED_WORD_FIXTURES = [
  { id: 'W1-get-used-to', sentence: 'It took me a long time to get used to it.', tap: 'used', text: 'get used to', cards: ['get used to'], kind: 'verb', meaning: 'become familiar with something new', es: 'acostumbrarse a' },
  { id: 'W1-look-forward', sentence: "We're all really looking forward to meeting you on Saturday!", tap: 'forward', text: 'looking forward to', cards: ['look forward to'], kind: 'verb', meaning: 'feel happy about a future event', es: 'tener ganas de' },
  { id: 'W1-rained', sentence: "In Manchester it was dark by five o'clock, and it rained nearly every day.", tap: 'rained', text: 'rained', cards: ['rain'], kind: 'verb', meaning: 'fall from the sky as water', es: 'llover' },
  { id: 'W1-as-long-as', sentence: "I'm sure I'd get used to it, as long as they train me.", tap: 'long', text: 'as long as', cards: ['as long as'], kind: 'other', meaning: 'only if', es: 'siempre que' },
  { id: 'W2-apply', sentence: "I intend to apply for a training course, but the deadline is next month and I haven't decided yet.", tap: 'apply', text: 'apply for', cards: ['apply for', 'apply'], kind: 'verb', meaning: 'ask in writing for a place', es: 'solicitar' },
  { id: 'W2-worried', sentence: "My goal is to become a primary school teacher, but I'm worried it's too late.", tap: 'worried', text: 'worried', cards: ['worried'], kind: 'adjective', meaning: 'not calm because of a possible problem', es: 'preocupado' },
  { id: 'W3-split', sentence: 'We split the bills equally.', tap: 'split', text: 'split', cards: ['split', 'split the bill', 'split the bills'], kind: 'verb', meaning: 'divide into equal parts', es: 'dividir' },
  { id: 'W4-set-off', sentence: 'Set off early and start at the Roman Baths.', tap: 'off', text: 'Set off', cards: ['set off'], kind: 'verb', meaning: 'start a journey', es: 'salir' },
  { id: 'W4-comes-up', sentence: 'They were built by the Romans nearly 2,000 years ago, and hot water still comes up from the ground today.', tap: 'comes', text: 'comes up', cards: ['come up'], kind: 'verb', meaning: 'move to the surface', es: 'salir a la superficie' },
  { id: 'W4-corner', sentence: "You can't swim in the Roman Baths, but just round the corner there's a modern spa.", tap: 'corner', text: 'round the corner', cards: ['round the corner', 'just round the corner'], kind: 'adverb', meaning: 'very near here', es: 'a la vuelta de la esquina' },
  { id: 'W4-row', sentence: 'In the afternoon, walk to the Royal Crescent, a curved row of thirty houses.', tap: 'row', text: 'row', cards: ['row', 'row of'], kind: 'noun', meaning: 'a line of things next to each other', es: 'una hilera' },
  { id: 'NAME-place', sentence: 'In Seville I used to eat outside with friends.', tap: 'Seville', name: true },
];

/** The sentence and the tapped word's number in it. */
export const savedWordPlace = (item) => ({ sentence: item.sentence, word: textTokens(item.sentence).findIndex((token) => token.text === item.tap) });

/** A good answer in the prompt's own shape. */
export const savedWordAnswer = (item) => item.name ? { name: true }
  : { name: false, text: item.text, card: item.cards[0], kind: item.kind, meaning: item.meaning, spanish: item.es };
