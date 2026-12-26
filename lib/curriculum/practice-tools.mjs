/**
 * The five Practice tools (task 49 · 7.57). /labs is a short hub and each tool
 * has its own page: /labs/writing, /labs/speaking and so on.
 */

import { talkLength } from '../b1b2/talk-length.mjs';

/**
 * @typedef {{ key: string, title: string, text: string, anchor: string }} PracticeTool
 * @type {readonly PracticeTool[]}
 */
export const PRACTICE_TOOLS = Object.freeze([
  { key: 'writing', title: 'Writing', text: 'Choose a task and get feedback on your writing.', anchor: 'writing' },
  { key: 'speaking', title: 'Speaking', text: 'Record a talk and get feedback.', anchor: 'speaking' },
  { key: 'pronunciation', title: 'Pronunciation', text: 'Listen to a sentence, say it and compare.', anchor: 'pronunciation' },
  { key: 'verb-forms', title: 'Verb forms', text: 'Practise irregular verbs such as go, went, gone.', anchor: 'verb-forms' },
  { key: 'discuss', title: 'Discuss and decide', text: 'Talk about five ideas with an AI partner and choose.', anchor: 'discuss' },
]);

/** @param {string} key */
export function practiceToolByKey(key) {
  return PRACTICE_TOOLS.find((tool) => tool.key === key) ?? null;
}

/**
 * The line on a tool's card. The speaking card gives the week's talk length.
 * @param {PracticeTool} tool
 * @param {number} week
 */
export function practiceToolText(tool, week) {
  return tool.key === 'speaking' ? `Speak for ${talkLength(week).text} and get feedback.` : tool.text;
}

/**
 * A tool page, keeping the week a learner came with: it decides whether the
 * writing counts for that week.
 * @param {string} key
 * @param {number | null} [week]
 */
export function practiceToolHref(key, week = null) {
  return week ? `/labs/${key}?week=${week}` : `/labs/${key}`;
}

/**
 * Old links such as /labs?week=1#writing: the page that anchor now lives on.
 * @param {string} hash
 * @param {number | null} [week]
 */
export function practiceToolHrefForHash(hash, week = null) {
  const tool = PRACTICE_TOOLS.find((entry) => `#${entry.anchor}` === hash);
  return tool ? practiceToolHref(tool.key, week) : null;
}
