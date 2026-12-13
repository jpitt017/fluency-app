/**
 * Part 3 discussion data for the speaking components.
 *
 * `discussAndDecideForWeek` is the historic theme-based fallback used by
 * week-page consumers. Keep its output stable: Task 36 is a Labs-only change.
 * `labDiscussAndDecideForWeek` and `discussAndDecidePool` are the separate
 * concrete, week-matched scenarios used by /labs.
 *
 * Pure and client-safe: no database or server-only imports.
 */
import setsJson from '../../supabase-b1-b2/content/curriculum/part3-sets.json' with { type: 'json' };

export const PART3_OPTION_COUNT = 5;

/**
 * Historic theme-based discussion frames used by week pages and their
 * existing fallback. Do not replace these with the Labs bank: that would
 * change week-page behaviour outside Task 36's scope.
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

const setsByWeek = new Map((setsJson.weeks ?? []).map((row) => [row.week, row]));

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
 * The unchanged theme-based fallback for a week row (`{ number, theme }`).
 * Weeks with authored content keep using their week payload directly.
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

/** The concrete Labs scenario for a week number or syllabus week row. */
export function labDiscussAndDecideForWeek(week) {
  const number = Number(typeof week === 'object' && week !== null ? (week.number ?? week.week) : week);
  if (!Number.isInteger(number) || number < 1 || number > 32) return null;
  const row = setsByWeek.get(number);
  if (!row) return null;
  return validDiscussAndDecide(row);
}

/**
 * The Part 3 rotation pool for the learner: current week first, followed by
 * other unlocked/learner-visible weeks in order. The caller passes only weeks
 * the viewer may access; locked/draft weeks are never inferred here.
 */
export function discussAndDecidePool(unlockedWeeks, currentWeek) {
  const unlocked = [...new Set((unlockedWeeks ?? []).filter(
    (week) => Number.isInteger(week) && week >= 1 && week <= 32,
  ))].sort((a, b) => a - b);
  const ordered = currentWeek != null && unlocked.includes(currentWeek)
    ? [currentWeek, ...unlocked.filter((week) => week !== currentWeek)]
    : unlocked;
  return ordered.flatMap((week) => {
    const part = labDiscussAndDecideForWeek(week);
    return part ? [{ id: `week-${week}-part3`, week, ...part }] : [];
  });
}
