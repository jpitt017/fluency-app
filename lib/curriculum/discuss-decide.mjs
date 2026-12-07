/**
 * The "Discuss and decide" speaking part (Cambridge-style Part 3) for every
 * syllabus week 1–32.
 *
 * Weeks 1–4 have authored scenarios in `weeks-01-04-details.json`
 * (`speaking.parts.discussAndDecide`); callers pass those in and this module is
 * not consulted. Weeks 5–32 have no authored part yet, so a deterministic
 * scenario is generated from the syllabus week itself: the theme is the
 * situation, and one of six B1 discussion frames supplies the five options and
 * the decision goal. The same week always produces the same part, so tests,
 * the prompt and the UI can never drift apart, and the partner's chat prompt
 * only ever sees validated text.
 *
 * Pure module: no imports, safe to load in unit tests and in the browser.
 */

export const PART3_OPTION_COUNT = 5;

/**
 * Six discussion frames. `options` are the five choices the learner and the
 * partner weigh up; `decision` is the goal; `opening` is the partner's first
 * line. `{theme}` is replaced with the week's lower-case theme.
 */
const FRAMES = [
  {
    options: [
      'Try a beginner-friendly activity together first',
      'Watch or read one good source about it',
      'Ask a friend who knows more to explain it',
      'Set a small weekly goal and track it',
      'Plan to practise it regularly for a month',
    ],
    decision: 'Agree on the best way to start with {theme} and give two reasons.',
    opening: 'I have been thinking about {theme} lately. Which of these five ways would you try first, and why?',
  },
  {
    options: [
      'Do it online from home',
      'Do it in person with a group',
      'Do it alone with a good guide',
      'Do it with a teacher or coach',
      'Combine two of these ways',
    ],
    decision: 'Choose the best way to practise {theme} this month and explain your choice.',
    opening: 'We need to decide how to practise {theme} this month. I would start online, but what do you think?',
  },
  {
    options: [
      'Spend a little money on a good tool or book',
      'Use only free resources',
      'Spend time instead of money',
      'Borrow or share with a friend',
      'Wait and see if we still want it next month',
    ],
    decision: 'Decide how much to invest in {theme} right now, and why that amount.',
    opening: 'Talking about {theme}: how much should we really invest in it right now? I am not sure money is the answer.',
  },
  {
    options: [
      'Make a short list of priorities first',
      'Talk it through with someone else first',
      'Try the easiest option first and review it',
      'Research the options for one week',
      'Decide together today without more research',
    ],
    decision: 'Agree on how to make decisions about {theme} in the future.',
    opening: 'When it comes to {theme}, I always rush my decisions. How should we decide things like this properly?',
  },
  {
    options: [
      'A quiet place with no distractions',
      'A café or library near other people',
      'Outdoors, walking while we talk',
      'Online, in a video call',
      'Wherever is most convenient that day',
    ],
    decision: 'Pick the best place to talk about {theme} together and say what makes it work.',
    opening: 'Before we talk about {theme}, where should we do it? I work better in a quiet place, honestly.',
  },
  {
    options: [
      'One big change straight away',
      'Several small changes over a few weeks',
      'Just talk about it and change nothing yet',
      'Ask an expert for advice first',
      'Try it for one week and then decide',
    ],
    decision: 'Decide what to change about {theme} in our lives, and when to start.',
    opening: 'This week I want to change something about {theme}. Should we go for one big change or lots of small ones?',
  },
];

function fill(template, theme) {
  return template.split('{theme}').join(theme);
}

function shortTheme(theme) {
  const text = String(theme ?? '').trim().toLowerCase();
  if (!text) return 'this week’s topic';
  // Keep the partner's sentence speakable: drop a trailing period and cap it.
  return text.replace(/[.!]+$/, '').slice(0, 80);
}

/**
 * A validated `DiscussAndDecidePart`, or null. Accepts the authored shape and
 * the generated shape; anything else (wrong counts, empty or oversized
 * strings, duplicates) is rejected so it can never reach a prompt.
 */
export function validDiscussAndDecide(value) {
  if (!value || typeof value !== 'object') return null;
  const topic = typeof value.topic === 'string' ? value.topic.trim() : '';
  const decisionTask = typeof value.decisionTask === 'string' ? value.decisionTask.trim() : '';
  const openingLine = typeof value.openingLine === 'string' ? value.openingLine.trim() : '';
  const options = Array.isArray(value.options) ? value.options : [];
  if (topic.length < 8 || topic.length > 200) return null;
  if (decisionTask.length < 8 || decisionTask.length > 180) return null;
  if (openingLine.length > 300) return null;
  if (options.length < 3 || options.length > 6) return null;
  const cleaned = options.map((option) => (typeof option === 'string' ? option.trim() : ''));
  if (cleaned.some((option) => option.length < 3 || option.length > 80)) return null;
  if (new Set(cleaned).size !== cleaned.length) return null;
  return { topic, options: cleaned, decisionTask, openingLine };
}

/**
 * The deterministic Part 3 scenario for a syllabus week row
 * (`{ number, theme, ... }`). Weeks 1–4 are normally served by their authored
 * part; this is the fallback for every week and the source for weeks 5–32.
 */
export function discussAndDecideForWeek(week) {
  if (!week || typeof week !== 'object') return null;
  const number = Number(week.number);
  if (!Number.isInteger(number) || number < 1 || number > 32) return null;
  const theme = shortTheme(week.theme);
  const frame = FRAMES[number % FRAMES.length];
  const part = {
    topic: `Week ${number}: ${String(week.theme ?? '').trim() || 'this week’s topic'}`,
    options: frame.options.map((option) => fill(option, theme)),
    decisionTask: fill(frame.decision, theme),
    openingLine: fill(frame.opening, theme),
  };
  return validDiscussAndDecide(part) ? part : null;
}
