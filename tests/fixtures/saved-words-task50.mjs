/**
 * Task 50: twelve more words from the course texts (Weeks 1–4), so that the
 * model comparison has 24. The shape is the one in saved-words.mjs; the "words"
 * eval keeps its own twelve.
 */
import { SAVED_WORD_FIXTURES } from './saved-words.mjs';

const winter = "I still miss the sun, but when I look back on that first winter, I'm proud that I didn't give up.";

export const EXTRA_SAVED_WORDS = [
  { id: 'W1-look-back-on', sentence: winter, tap: 'back', text: 'look back on', cards: ['look back on'], kind: 'verb', meaning: 'think about a time in the past', es: 'recordar' },
  { id: 'W1-miss', sentence: winter, tap: 'miss', text: 'miss', cards: ['miss'], kind: 'verb', meaning: 'feel sad because something is not with you', es: 'echar de menos' },
  { id: 'W1-faced', sentence: 'The first challenge I faced was the weather.', tap: 'faced', text: 'faced', cards: ['face', 'face a challenge'], kind: 'verb', meaning: 'have to deal with something difficult', es: 'afrontar' },
  { id: 'W2-find-out', sentence: "If you volunteer for a few hours a week, you'll find out whether you really enjoy it, and it will look great on your application.", tap: 'out', text: 'find out', cards: ['find out'], kind: 'verb', meaning: 'learn a fact that you did not know', es: 'averiguar' },
  { id: 'W2-deadline', sentence: 'Then apply before the deadline.', tap: 'deadline', text: 'deadline', cards: ['deadline'], kind: 'noun', meaning: 'the last day when you can do something', es: 'fecha límite' },
  { id: 'W3-get-on-with', sentence: 'We all have different routines (I work nights twice a week), but we get on with each other really well, and we usually cook together on Sundays.', tap: 'get', text: 'get on with', cards: ['get on with', 'get on'], kind: 'verb', meaning: 'have a good relationship with someone', es: 'llevarse bien con' },
  { id: 'W3-take-turns', sentence: 'We take turns every week.', tap: 'turns', text: 'take turns', cards: ['take turns'], kind: 'verb', meaning: 'do something one after the other', es: 'turnarse' },
  { id: 'W3-rota', sentence: "There's a rota on the kitchen wall.", tap: 'rota', text: 'rota', cards: ['rota'], kind: 'noun', meaning: 'a list that shows who does each job', es: 'cuadro de turnos' },
  { id: 'W3-other-hand', sentence: 'On the other hand, nobody minds a bit of noise at weekends.', tap: 'hand', text: 'On the other hand', cards: ['on the other hand'], kind: 'other', meaning: 'used to give a different idea', es: 'por otro lado' },
  { id: 'W4-served', sentence: 'Scones are served with cream and jam, but be careful: in some parts of England, people argue about which one goes on first!', tap: 'served', text: 'served', cards: ['serve'], kind: 'verb', meaning: 'give food to people', es: 'servir' },
  { id: 'W4-uneven', sentence: 'The streets are very old and uneven, so please be careful where you walk.', tap: 'uneven', text: 'uneven', cards: ['uneven'], kind: 'adjective', meaning: 'not flat', es: 'irregular' },
  { id: 'NAME-Inverness', sentence: 'My grandmother had left me a small house near Inverness, so I decided to try it for a year.', tap: 'Inverness', name: true },
];

export const TASK50_WORDS = [...SAVED_WORD_FIXTURES, ...EXTRA_SAVED_WORDS];
