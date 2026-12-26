#!/usr/bin/env node
/**
 * Whole-course readiness gate. A ready week must satisfy the authored-content
 * checklist; pilot and draft gaps are reported as warnings so authors can see
 * remaining work without blocking the learner pilot or unrelated development.
 */
import { createHash } from 'node:crypto';
import { inputSupportIssues } from '../lib/curriculum/input-support-check.mjs';
import { typedGrammarContentIssues } from '../lib/curriculum/grammar-marking-content.mjs';
import { RHOTIC_OR_AME, hasLetters, ipaNotationIssues, respellingIssues, sayItAudioIssues, sayItIssues } from '../lib/curriculum/ipa-notation.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { supportLevelProblems } from '../lib/curriculum/support-level.mjs';
import {
  cefrBalanceWarnings,
  glossOverlapIssues,
  newCardIssues,
  stretchIssues,
  wordsToKnowCardIssues,
  writingRangeIssues,
} from '../lib/curriculum/content-rules.mjs';
import { weekDetails } from '../lib/curriculum/content/week-details.mjs';
import { vocabularyExercises } from '../lib/curriculum/content/vocabulary-exercises.mjs';
import { readingSupport } from '../lib/curriculum/content/reading-support.mjs';
import { listeningSupport } from '../lib/curriculum/content/listening-support.mjs';
import { speakingSupport } from '../lib/curriculum/content/speaking-support.mjs';
import { speakingRoutes } from '../lib/curriculum/content/speaking-routes.mjs';
import { vocabularyReview } from '../lib/curriculum/content/vocabulary-review.mjs';
import { vocabularySentences } from '../lib/curriculum/content/vocabulary-sentences.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CURRICULUM = resolve(ROOT, 'supabase-b1-b2/content/curriculum');
const DEFAULT_REPORT = resolve(ROOT, '.arena-work/week-content-report.md');
const loadJson = (name) => JSON.parse(readFileSync(resolve(CURRICULUM, name), 'utf8'));
const words = (value) => typeof value === 'string' ? value.trim().split(/\s+/).filter(Boolean).length : 0;
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

const legacyDetailRewrites = JSON.parse(readFileSync(resolve(ROOT, 'lib/curriculum/input-detail-rewrite-baseline.json'), 'utf8'));

const CHECKLIST_SECTIONS = [
  'reading and listening Before / Words to know / After',
  'text-dependent detail questions with text-based distractors',
  'reading and listening short source quotes',
  'grammar sayIt',
  'grammar whyNot',
  'typed grammar item hints and contraction keys',
  'grammar ruleExamples',
  'Spanish collocation contrasts',
  'vocabulary match examples',
  'reading and listening glosses',
  'reading and listening gloss-check reasons',
  'Gist questions with main-idea keys and plausible details',
  'vocabulary gap-fill examples and useful patterns',
  'authored Type-the-word sentences',
  'item reasons of at least eight words',
  'accepted answers consistent with reasons and exclusions',
  'perfect-tense form boxes',
  'yourSentence onTargetWhen targets',
  'writing phrase / paragraph / example entries',
  'writing featured-word examples',
  'P1–P4 writing paragraph plans',
  'four speaking parts',
  'speaking route (plan card)',
  'Cambridge writing frame',
  'Rewrite evaluation cases',
  'natural-speed audio',
  'pronunciation focus, key phrases and feedback rules',
  'content rule 2.1: glosses and gloss checks do not repeat Words to know or card words',
  'content rule 2.2: Words to know are not card words',
  'content rule 2.3: writing range matches the syllabus',
  'content rule 2.5: B1–B2 only (no stretch or C1 tags)',
  'content rule 5.9: new cards a week and bank cards',
];

/** Sections whose content covers every syllabus week, not only weeks that
 *  already have a detail bundle: they get their own loop below instead of the
 *  bundle-absent fallback (weeks 5–32 have no detail bundle but do have
 *  authored pronunciation content). */
const ALL_WEEK_SECTIONS = new Set([
  'pronunciation focus, key phrases and feedback rules',
  'content rule 2.3: writing range matches the syllabus',
  'content rule 2.5: B1–B2 only (no stretch or C1 tags)',
]);

/** Task 49 Phase 2: rules that block release of a week. On a draft week
 *  they never fail CI; the report lists them under "To fix before release". */
export const RELEASE_RULE_SECTIONS = Object.freeze({
  '2.1': 'content rule 2.1: glosses and gloss checks do not repeat Words to know or card words',
  '2.2': 'content rule 2.2: Words to know are not card words',
  '2.3': 'content rule 2.3: writing range matches the syllabus',
  '2.5': 'content rule 2.5: B1–B2 only (no stretch or C1 tags)',
  '5.9': 'content rule 5.9: new cards a week and bank cards',
});

function addMissing(missing, week, section, itemId, detail) {
  missing.push({ week, section, itemId: itemId || `W${week}-section`, detail });
}

function addPending(pending, week, section, itemId, dependency, detail) {
  pending.push({ week, section, itemId: itemId || `W${week}-section`, dependency, detail });
}

function checkItemReason(item, week, section, missing) {
  if (!hasText(item?.reason) || words(item.reason) < 8) {
    addMissing(missing, week, section, item?.id, 'reason is missing or shorter than eight words');
  }
}

function checkAnsweredItem(item, week, section, missing, { requireAccepted = false, checkWhyNot = false } = {}) {
  checkItemReason(item, week, section, missing);
  const options = Array.isArray(item?.options) ? item.options : [];
  const key = item?.key ?? (Number.isInteger(item?.answer_index) ? options[item.answer_index] : undefined);
  const accepted = item?.accepted ?? item?.accept;
  if (requireAccepted && key !== undefined && !Array.isArray(accepted)) {
    addMissing(missing, week, section, item?.id, 'accepted answers must be an explicit list');
  }
  const keys = Array.isArray(key) ? key.flat(Infinity) : [key];
  const acceptedValues = Array.isArray(accepted) ? accepted.flat(Infinity) : [];
  const answerMatchesOption = (option) => {
    if (Array.isArray(key)) {
      const parts = String(option).split(/\s*\.\.\.\s*/).map((part) => part.trim().toLocaleLowerCase());
      return parts.length === key.length && parts.every((part, index) => {
        const keyPart = key[index];
        const acceptedPart = Array.isArray(accepted?.[index]) ? accepted[index] : [];
        return [keyPart, ...acceptedPart].some((answer) => typeof answer === 'string' && answer.trim().toLocaleLowerCase() === part);
      });
    }
    return [key, ...acceptedValues].some((answer) => typeof answer === 'string' && answer.trim().toLocaleLowerCase() === String(option).trim().toLocaleLowerCase());
  };
  const wrongOptions = checkWhyNot ? options.filter((option) => !answerMatchesOption(option)) : [];
  const whyNot = item?.whyNot && typeof item.whyNot === 'object' && !Array.isArray(item.whyNot) ? item.whyNot : {};
  for (const option of wrongOptions) {
    if (!hasText(whyNot[option])) {
      addMissing(missing, week, section, item?.id, `whyNot explanation is missing for option “${option}”`);
    }
  }
  for (const answer of [...keys, ...acceptedValues]) {
    if (typeof answer === 'string' && Object.hasOwn(whyNot, answer)) {
      addMissing(missing, week, section, item?.id, `accepted answer “${answer}” is also listed as whyNot`);
    }
  }
  // The reason must actually refer to the authored answer, not merely be long.
  // For multi-part keys, each answer must be supported by the per-gap key/reason
  // content in the authoring source; this reports absent authored rationale and
  // leaves semantic review of paraphrases to the existing marking/eval tests.
  if (keys.some((answer) => typeof answer !== 'string' || !hasText(answer))) {
    addMissing(missing, week, section, item?.id, 'answer key is empty, so its reason cannot support it');
  }
}

/** Audit an already-loaded course bundle; exported for fast unit tests. */
export function auditWeekContent({ syllabus, statuses, details, vocabulary, reading, listening, writingSupport, speakingSupport, speakingRoutes, vocabReview, vocabSentences, inputReasons, inputDetailReview, pronunciation, ipaDictionary, writingBank }) {
  const missing = [];
  const pending = [];
  const warnings = [];
  const errors = [];
  const statusRows = Array.isArray(statuses?.weeks) ? statuses.weeks : [];
  const syllabusWeeks = Array.isArray(syllabus?.weeks) ? syllabus.weeks : [];
  const knownWeeks = new Set(syllabusWeeks.map((week) => week.number));
  const seen = new Set();

  for (const row of statusRows) {
    if (!Number.isInteger(row?.week) || !['ready', 'pilot', 'draft'].includes(row?.status)) {
      errors.push(`Invalid week-content status row: ${JSON.stringify(row)}`);
      continue;
    }
    if (!knownWeeks.has(row.week)) errors.push(`Status exists for unknown week ${row.week}`);
    if (seen.has(row.week)) errors.push(`Duplicate status for week ${row.week}`);
    seen.add(row.week);
  }
  for (const week of knownWeeks) if (!seen.has(week)) errors.push(`Week ${week} has no ready/pilot/draft status`);
  for (const week of seen) if (!knownWeeks.has(week)) errors.push(`Status exists for unknown week ${week}`);

  const typedGrammarIssues = typedGrammarContentIssues(details);
  const detailWeeks = new Map((details?.weeks ?? []).map((week) => [week.number, week]));
  const vocabularyWeeks = new Map((vocabulary?.weeks ?? []).map((week) => [week.week, week]));
  const readingWeeks = new Map((reading?.weeks ?? []).map((week) => [week.week, week]));
  const listeningWeeks = new Map((listening?.weeks ?? []).map((week) => [week.week, week]));
  const speakingWeeks = new Map((speakingSupport?.weeks ?? []).map((week) => [week.week, week]));
  const speakingRouteWeeks = new Map((speakingRoutes?.weeks ?? []).map((row) => [row.week, row]));
  const detailReviewById = new Map((inputDetailReview?.items ?? []).map((item) => [item.id, item]));
  const inputReasonById = new Map((inputReasons?.items ?? []).map((item) => [item.id, item]));

  // Task 30: every week carries one Spanish/Catalan-speaker pronunciation
  // focus, its model sentence with stress, and key phrases with British IPA.
  // Validated for all 32 weeks (ready weeks block, drafts warn); the shared
  // word dictionary fails closed for the whole course.
  const pronunciationSection = 'pronunciation focus, key phrases and feedback rules';
  const pronunciationWeeks = new Map((pronunciation?.weeks ?? []).map((row) => [row.week, row]));
  const focusKeys = new Set(Array.isArray(pronunciation?.focusKeys) ? pronunciation.focusKeys : []);
  for (const week of [...knownWeeks].sort((a, b) => a - b)) {
    const entry = pronunciationWeeks.get(week);
    const itemId = `W${week}-pronunciation`;
    if (!entry) {
      addMissing(missing, week, pronunciationSection, itemId, 'no pronunciation focus is authored for this week');
      continue;
    }
    if (!focusKeys.has(entry.focusKey)) {
      addMissing(missing, week, pronunciationSection, itemId, `focusKey "${entry.focusKey}" is not one of the seven focus keys`);
    }
    if (!hasText(entry.focus) || !hasText(entry.tip) || !hasText(entry.model) || !hasText(entry.modelStress)) {
      addMissing(missing, week, pronunciationSection, itemId, 'focus, tip, model sentence and model stress are all required');
    } else if (!/[A-Z]{2,}/.test(entry.modelStress)) {
      addMissing(missing, week, pronunciationSection, itemId, 'modelStress must mark the stressed word of the model sentence');
    }
    if (words(entry.tip) < 12) {
      addMissing(missing, week, pronunciationSection, itemId, 'the focus tip needs at least twelve words of learner-facing guidance');
    }
    const phrases = Array.isArray(entry.keyPhrases) ? entry.keyPhrases : [];
    if (phrases.length < 2) {
      addMissing(missing, week, pronunciationSection, itemId, 'at least two key phrases with IPA are required');
    }
    phrases.forEach((phrase, index) => {
      const phraseId = `W${week}-pronunciation-phrase-${index + 1}`;
      if (!hasText(phrase?.phrase) || words(phrase.phrase) > 5) {
        addMissing(missing, week, pronunciationSection, phraseId, 'the key phrase must be a short learner-facing phrase (at most five words)');
      }
      if (!hasText(phrase?.ipa) || !hasLetters(phrase.ipa)) {
        addMissing(missing, week, pronunciationSection, phraseId, 'British IPA for the key phrase is required');
        return;
      }
      if (RHOTIC_OR_AME.test(phrase.ipa)) {
        addMissing(missing, week, pronunciationSection, phraseId, 'the IPA must be British: no rhotic /r/ after a vowel and no American symbols');
      }
      for (const issue of ipaNotationIssues(phrase.ipa, phrase.phrase)) {
        addMissing(missing, week, pronunciationSection, phraseId, issue);
      }
      if (!hasText(phrase.stress)) {
        addMissing(missing, week, pronunciationSection, phraseId, 'the stress guidance line is required');
      }
      if (!hasText(phrase.weakForms) || !hasText(phrase.tip)) {
        addMissing(missing, week, pronunciationSection, phraseId, 'weak-form guidance and a B1 tip are both required');
      } else if (words(phrase.tip) < 6) {
        addMissing(missing, week, pronunciationSection, phraseId, 'the key-phrase tip needs at least six words');
      }
      for (const issue of sayItIssues({
        written: phrase.phrase,
        said: phrase.ipa,
        tip: `${phrase.weakForms ?? ''} ${phrase.tip ?? ''}`.trim(),
      })) {
        addMissing(missing, week, pronunciationSection, phraseId, issue);
      }
    });
  }
  for (const [word, ipa] of Object.entries(ipaDictionary?.words ?? {})) {
    if (!hasText(word) || !hasLetters(ipa)) {
      errors.push(`IPA dictionary: "${word}" needs a spoken form with letters`);
      continue;
    }
    if (RHOTIC_OR_AME.test(ipa)) {
      errors.push(`IPA dictionary: "${word}" must be British, not rhotic/American (${ipa})`);
    }
    for (const issue of ipaNotationIssues(`/${ipa}/`, word)) {
      errors.push(`IPA dictionary: "${word}" — ${issue}`);
    }
  }

  // Task 49 Phase 2 content rules, for every syllabus week.
  const bankTasks = Array.isArray(writingBank?.tasks) ? writingBank.tasks : [];
  const writingLadder = (syllabus?.skillLadders ?? []).find((ladder) => ladder?.key === 'writing')?.levels ?? [];
  const inBlock = (weeks, week) => {
    const [from, to] = String(weeks ?? '').split('-').map(Number);
    return Number.isInteger(from) && week >= from && week <= (Number.isInteger(to) ? to : from);
  };
  const addRule = (week, issue) => addMissing(missing, week, RELEASE_RULE_SECTIONS[issue.rule], issue.itemId, issue.detail);
  for (const week of [...knownWeeks].sort((a, b) => a - b)) {
    const detail = detailWeeks.get(week);
    const readingSupport = readingWeeks.get(week);
    const listeningSupport = listeningWeeks.get(week);
    if (detail) {
      for (const issue of glossOverlapIssues({ week, detail, reading: readingSupport, listening: listeningSupport })) addRule(week, issue);
      for (const issue of wordsToKnowCardIssues({ week, detail, reading: readingSupport, listening: listeningSupport })) addRule(week, issue);
      for (const issue of newCardIssues({ week, detail })) addRule(week, issue);
      const cards = ['core', 'collocations', 'optional'].flatMap((group) => detail.vocabulary?.[group] ?? []);
      for (const warning of cefrBalanceWarnings({ week, cards })) warnings.push({ week, ...warning });
    }
    // 2.3: the plan card's range field, its prompt, the course's Write step,
    // the syllabus ladder and every Writing Lab bank task for this week.
    const sources = [];
    if (detail?.writing) {
      sources.push({ itemId: `W${week}-writing-plan`, range: detail.writing.words, text: detail.writing.prompt });
    }
    if (week <= 4) {
      for (const step of details?.writing?.steps ?? []) {
        if (hasText(step?.what)) sources.push({ itemId: `W${week}-writing-step-${step.step}`, text: step.what });
      }
      if (hasText(details?.pilotRules?.writing)) sources.push({ itemId: `W${week}-pilot-writing-rule`, text: details.pilotRules.writing });
    }
    for (const level of writingLadder) {
      if (inBlock(level?.weeks, week)) sources.push({ itemId: `W${week}-syllabus-writing-ladder`, text: level.value });
    }
    for (const task of bankTasks) {
      const block = /^w(\d{2})-(\d{2})-/.exec(task?.id ?? '');
      if (block && week >= Number(block[1]) && week <= Number(block[2])) {
        sources.push({ itemId: `W${week}-${task.id}`, range: task.wordRange, text: task.prompt });
      }
    }
    for (const issue of writingRangeIssues({ week, sources })) addRule(week, issue);
    // 2.5: no stretch or C1 tags in the syllabus week or its bundle.
    const syllabusWeek = syllabusWeeks.find((row) => row.number === week);
    for (const issue of stretchIssues({ week, content: syllabusWeek, itemPrefix: `W${week}-syllabus.` })) addRule(week, issue);
    if (detail) for (const issue of stretchIssues({ week, content: detail, itemPrefix: `W${week}-detail.` })) addRule(week, issue);
  }

  for (const week of [...knownWeeks].sort((a, b) => a - b)) {
    const detail = detailWeeks.get(week);
    const vocab = vocabularyWeeks.get(week);
    if (!detail || !vocab) {
      const absent = [];
      if (!detail) absent.push('week detail bundle');
      if (!vocab) absent.push('vocabulary exercise bundle');
      for (const section of CHECKLIST_SECTIONS) {
        if (ALL_WEEK_SECTIONS.has(section)) continue;
        const slug = section.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        addMissing(missing, week, section, `W${week}-${slug}`, `${absent.join(' and ')} is not authored; this checklist section has no items yet`);
      }
      // Future weeks have not been authored yet; one stable section-level ID
      // per criterion makes the remaining work visible without inventing item IDs.
      continue;
    }

    const practice = detail.grammar?.practice;
    const sayIt = detail.grammar?.sayIt;
    if (!Array.isArray(sayIt) || !sayIt.length) {
      addMissing(missing, week, 'grammar sayIt', `W${week}-sayIt`, 'no pronunciation entries are authored');
    } else {
      sayIt.forEach((entry, index) => {
        const entryId = entry.id || `W${week}-sayIt-${index + 1}`;
        if (!hasText(entry?.written) || !hasText(entry?.said) || !hasText(entry?.tip)) {
          addMissing(missing, week, 'grammar sayIt', entryId, 'written form, pronunciation and tip are all required');
        }
        for (const issue of sayItIssues(entry)) {
          addMissing(missing, week, 'grammar sayIt', entryId, issue);
        }
      });
      // Every line needs its clip, but recording waits for the owner's OK, so a
      // missing one is reported as pending and does not fail a ready week.
      sayIt.forEach((entry, index) => {
        for (const issue of sayItAudioIssues(entry)) addPending(pending, week, 'grammar sayIt audio', `W${week}-sayIt-${index + 1}`, 'recorded Say it audio (task 49 · 7.41)', issue);
      });
      for (const issue of respellingIssues(sayIt)) addMissing(missing, week, 'grammar sayIt', `W${week}-sayIt`, issue);
    }
    const grammarItems = practice?.items ?? [];
    for (const issue of typedGrammarIssues.filter((entry) => entry.week === week.number)) {
      addMissing(missing, week, 'typed grammar item hints and contraction keys', issue.id, issue.message);
    }
    // formBox.sayIt.ipa uses the same notation convention.
    for (const item of grammarItems) {
      const said = item?.formBox?.sayIt?.ipa;
      if (typeof said !== 'string' || !said.trim()) continue;
      if (RHOTIC_OR_AME.test(said) || !hasLetters(said)) {
        addMissing(missing, week, 'grammar sayIt', `${item.id ?? 'formBox'}-sayIt-ipa`, 'formBox.sayIt.ipa carries no spoken form or uses rhotic or American-only symbols');
        continue;
      }
      for (const issue of ipaNotationIssues(said, 'formBox.sayIt.ipa')) {
        addMissing(missing, week, 'grammar sayIt', `${item.id ?? 'formBox'}-sayIt-ipa`, issue);
      }
    }
    for (const item of grammarItems) {
      checkAnsweredItem(item, week, 'grammar whyNot / reason / accepted-answer consistency', missing, { requireAccepted: true, checkWhyNot: item.step === 'Choose' });
      const perfectItem = /(?:present|past)-perfect/i.test(item.rule ?? '');
      if (perfectItem && !hasText(item.formBox?.pattern)) {
        addMissing(missing, week, 'perfect-tense form boxes', item.id, 'perfect-tense item needs a form box with its pattern');
      }
    }
    const rules = detail.grammar?.ruleExamples;
    if (!rules || typeof rules !== 'object' || Array.isArray(rules) || !Object.keys(rules).length) {
      addMissing(missing, week, 'grammar ruleExamples', `W${week}-ruleExamples`, 'no grammar rule examples are authored');
    } else {
      for (const [rule, examples] of Object.entries(rules)) {
        if (!Array.isArray(examples) || !examples.length || !examples.every(hasText)) {
          addMissing(missing, week, 'grammar ruleExamples', rule, 'each grammar rule needs usable example sentences');
        }
      }
    }

    for (const [index, entry] of (detail.vocabulary?.collocations ?? []).entries()) {
      if (!hasText(entry.es)) addMissing(missing, week, 'Spanish collocation contrasts', entry.target || `W${week}-COL${index + 1}`, 'Spanish equivalent or contrast is missing');
    }
    for (const item of vocab.match?.items ?? []) {
      if (!hasText(item.example)) addMissing(missing, week, 'vocabulary match examples', item.id, 'matching word needs an example');
      // Matching cards are not answer-graded; their example and definition are
      // the teaching rationale, while scored items below require an eight-word reason.
    }

    for (const [sectionName, rows] of [['reading glosses', readingWeeks.get(week)?.glosses], ['listening glosses', listeningWeeks.get(week)?.glosses]]) {
      if (!Array.isArray(rows) || !rows.length) addMissing(missing, week, 'reading and listening glosses', `W${week}-${sectionName.replaceAll(' ', '-')}`, `${sectionName} are missing`);
      for (const [index, gloss] of (rows ?? []).entries()) {
        if (!hasText(gloss.tap) || !hasText(gloss.meaning) || !hasText(gloss.es)) addMissing(missing, week, 'reading and listening glosses', gloss.tap || `W${week}-GLOSS-${index + 1}`, 'gloss needs its highlighted term, meaning and Spanish equivalent');
      }
    }
    for (const [mode, supportWeek] of [['reading', readingWeeks.get(week)], ['listening', listeningWeeks.get(week)]]) {
      const inputWeek = details?.[mode]?.weeks?.find((entry) => entry.week === week);
      for (const issue of inputSupportIssues(supportWeek, inputWeek?.text ?? inputWeek?.script ?? '', mode)) {
        addMissing(missing, week, 'reading and listening Before / Words to know / After', `W${week}-${mode}-support`, issue);
      }
      for (const [index, item] of (supportWeek?.glossCheck ?? []).entries()) {
        if (!hasText(item.feedback) || words(item.feedback) < 8) {
          addMissing(missing, week, 'reading and listening gloss-check reasons', `W${week}-${mode}-glossCheck-${index + 1}`, 'answer feedback is missing or shorter than eight words');
        }
        if (!Array.isArray(item.options) || !Number.isInteger(item.answerIndex) || item.answerIndex < 0 || item.answerIndex >= item.options.length) {
          addMissing(missing, week, 'reading and listening gloss-check reasons', `W${week}-${mode}-glossCheck-${index + 1}`, 'answer index does not point to an authored option');
        }
      }
    }
    for (const mode of ['reading', 'listening']) {
      const inputWeek = details?.[mode]?.weeks?.find((entry) => entry.week === week);
      const questions = inputWeek?.questions ?? [];
      if (!questions.some((question) => question.step === 'Detail')) addMissing(missing, week, 'text-dependent detail questions with text-based distractors', `W${week}-${mode}-detail`, 'no detail questions are authored');
      const gistItems = questions.filter((question) => question.step === 'Gist');
      if (!gistItems.length) addMissing(missing, week, 'Gist questions with main-idea keys and plausible details', `W${week}-${mode}-gist`, `${mode} has no gist question`);
      for (const question of questions) {
        const authored = inputReasonById.get(question.id);
        const source = inputWeek?.text ?? inputWeek?.script ?? '';
        if (!hasText(authored?.sourceLine) || !source.includes(authored.sourceLine) || words(authored.sourceLine) > 50) {
          addMissing(missing, week, 'reading and listening short source quotes', question.id, 'needs a short exact quote from this text (at most 50 words)');
        }
        if (question.step === 'Detail') {
          const review = detailReviewById.get(question.id);
          const snapshot = JSON.stringify([question.question, question.options, question.key]);
          const current = review && JSON.stringify([review.question, review.options, review.key]) === snapshot
            && review.week === week && review.skill === mode;
          if (!current || typeof review.needsText !== 'boolean' || typeof review.distractorsFromText !== 'boolean' || !hasText(review.note)) {
            addMissing(missing, week, 'text-dependent detail questions with text-based distractors', question.id, 'needs current human review of text-dependence and every distractor, tied to the exact question/options/key');
          } else if (!review.needsText || !review.distractorsFromText) {
            const digest = createHash('sha256').update(snapshot).digest('hex');
            if (legacyDetailRewrites[question.id] === digest) {
              addPending(pending, week, 'text-dependent detail questions with text-based distractors', question.id, 'Task 22 owner question rewrites', review.note);
            } else {
              addMissing(missing, week, 'text-dependent detail questions with text-based distractors', question.id, review.note);
            }
          }
        }
        if (question.step === 'Gist') {
          const choices = Array.isArray(question.options) ? question.options : [];
          if (choices.length !== 3 || new Set(choices).size !== 3) {
            addMissing(missing, week, 'Gist questions with main-idea keys and plausible details', question.id, 'gist needs three distinct options based on the text');
          }
          if (!choices.includes(question.key)) {
            addMissing(missing, week, 'Gist questions with main-idea keys and plausible details', question.id, 'gist key must be one of the authored options');
          }
          if (!hasText(authored?.reason) || authored.reason.length < 100) {
            addMissing(missing, week, 'Gist questions with main-idea keys and plausible details', question.id, 'gist reason must explain why the wrong options are details, not the main idea');
          }
        }
        if (!hasText(authored?.reason) || words(authored.reason) < 8) {
          addMissing(missing, week, `${mode} item reasons of at least eight words`, question.id, 'answer explanation is missing or shorter than eight words');
        }
        if (!authored || authored.key !== question.key) {
          addMissing(missing, week, `${mode} accepted-answer/reason consistency`, question.id, 'authored rationale key does not match the question key');
        }
      }
    }

    for (const [sectionName, items] of [['vocabulary gap-fill', vocab.text?.items], ['Type-the-word', vocab.typeTheWord?.items]]) {
      for (const item of items ?? []) {
        if (!hasText(item.example)) addMissing(missing, week, 'vocabulary gap-fill examples', item.id, `${sectionName} example is missing`);
        if (String(item.key ?? '').trim().includes(' ') && !hasText(item.pattern)) addMissing(missing, week, 'vocabulary gap-fill patterns', item.id, 'multiword answer needs a useful pattern');
        if (sectionName === 'Type-the-word' && !hasText(item.sentence)) addMissing(missing, week, 'authored Type-the-word sentences', item.id, 'authored learner-facing sentence is missing');
        checkAnsweredItem(item, week, `${sectionName} item reason / accepted-answer consistency`, missing, { requireAccepted: sectionName === 'Type-the-word' });
      }
    }
    for (const sectionName of ['chooseVerb', 'wordForms']) {
      for (const item of vocab[sectionName] ?? []) checkAnsweredItem(item, week, `${sectionName} item reason / accepted-answer consistency`, missing);
    }
    for (const item of vocab.yourSentence ?? []) {
      if (!hasText(item.onTargetWhen)) addMissing(missing, week, 'yourSentence onTargetWhen targets', item.id, 'observable on-target target is missing');
    }
    for (const item of vocabReview?.items?.filter((row) => row.week === week) ?? []) checkAnsweredItem(item, week, 'vocabulary review item reason / accepted-answer consistency', missing);
    for (const item of vocabSentences?.items?.filter((row) => row.id?.startsWith(`V${week}-`)) ?? []) {
      if (!hasText(item.pattern) || !hasText(item.prompt) || !item.examples?.some(hasText)) addMissing(missing, week, 'vocabulary sentence support', item.id, 'needs prompt, pattern and example');
    }

    for (const [index, entry] of (detail.writing?.usefulLanguage ?? []).entries()) {
      const id = `W${week}-writing-phrase-${index + 1}`;
      for (const field of ['phrase', 'paragraph', 'example']) {
        if (field === 'paragraph' ? !Number.isInteger(entry?.paragraph) || entry.paragraph < 1 || entry.paragraph > 4 : !hasText(entry?.[field])) {
          addMissing(missing, week, 'writing phrase / paragraph / example', id, `${field} is missing or invalid`);
        }
      }
    }
    const featuredExamples = detail.writing?.featuredExamples;
    for (const word of detail.writing?.featuredWords ?? []) {
      if (!featuredExamples || typeof featuredExamples !== 'object' || Array.isArray(featuredExamples)
          || !Array.isArray(featuredExamples[word]) || !featuredExamples[word].length || !featuredExamples[word].every(hasText)) {
        addMissing(missing, week, 'writing featured-word examples', `W${week}-writing-featured-${word}`, `featured word “${word}” needs at least one short collocation`);
      }
    }
    const planFrame = detail.writing?.planFrame;
    const validPlan = Array.isArray(planFrame) && planFrame.length === 4
      && planFrame.every((entry, index) => entry && typeof entry === 'object' && !Array.isArray(entry)
        && entry.paragraph === `P${index + 1}`
        && hasText(entry.whatToSay)
        && Array.isArray(entry.language) && entry.language.length > 0 && entry.language.every(hasText));
    if (!validPlan) {
      addMissing(missing, week, 'P1–P4 writing paragraph plans', `W${week}-writing-frame`, 'needs exactly P1–P4, each with whatToSay and at least one language item');
    }
    if (week === 1) {
      const examWriting = writingSupport?.checkpoint1?.writing;
      if (!Array.isArray(examWriting?.prompts) || examWriting.prompts.length < 2 || !examWriting.prompts.every((prompt) => hasText(prompt.label) && hasText(prompt.text))
          || !examWriting.conditions?.some((condition) => /30 minutes/i.test(condition.value ?? ''))
          || !examWriting.conditions?.some((condition) => /pasting disabled/i.test(condition.value ?? ''))
          || !examWriting.conditions?.some((condition) => /one submission/i.test(condition.value ?? ''))) {
        addMissing(missing, week, 'Cambridge writing frame', 'checkpoint1-writing-frame', 'needs two authored exam prompts and the 30-minute, no-pasting, one-submission conditions');
      }
    }

    // Four Cambridge-style speaking parts are authored as the four-turn
    // conversation prompt sequence; this is also pinned by validate:details.
    const speakingParts = detail.speaking?.conversation?.turns;
    if (speakingParts?.length !== 4 || !speakingParts.every((part) => hasText(part.partner) && hasText(part.learner) && hasText(part.followUp))) {
      addMissing(missing, week, 'four speaking parts', `W${week}-speaking`, 'needs four authored turns, each with partner prompt, learner task and follow-up');
    }

    // Task 20: the Part 2 planning card needs the week's speaking route —
    // the clearer prompt, a 4–5 step route with the language for each step,
    // and the after-recording checklist used at the self-check. Weeks without
    // a detail bundle hit the section loop above, so later weeks are held to
    // the same requirement before they can be marked ready.
    const speakingRoute = speakingRouteWeeks.get(week);
    const routeSteps = Array.isArray(speakingRoute?.route) ? speakingRoute.route : [];
    const routeChecklist = Array.isArray(speakingRoute?.checklist) ? speakingRoute.checklist : [];
    if (!hasText(speakingRoute?.prompt)
        || routeSteps.length < 4 || routeSteps.length > 5
        || !routeSteps.every((step) => hasText(step?.step) && hasText(step?.language))
        || routeChecklist.length < 3
        || !routeChecklist.every(hasText)) {
      addMissing(missing, week, 'speaking route (plan card)', `W${week}-speaking-route`, 'needs the clearer prompt, a 4–5 step route with language for each step, and an after-recording checklist of at least three points');
    }

    // Task 49 (1.18): the starters a week authors must match its support
    // level (full / Need help? / points only / prompt only).
    const syllabusWeek = syllabusWeeks.find((row) => row.number === week);
    const writingUseful = Array.isArray(detail.writing?.usefulLanguage) ? detail.writing.usefulLanguage : [];
    const writingStarters = [1, 2, 3, 4].map((paragraph) => writingUseful.filter((entry) => entry?.paragraph === paragraph).length);
    const speakingStarters = routeSteps.map((step) => (hasText(step?.language) ? String(step.language).split(' · ').length : 0));
    for (const problem of supportLevelProblems({ week, level: syllabusWeek?.supportLevel, speakingStarters, writingStarters })) {
      addMissing(missing, week, 'support level (scaffolding fade)', `W${week}-support-level`, problem);
    }

    // This is a separate source-level evaluation suite, called by runChecks().
    // Mark the criterion complete in the per-week audit when its authored
    // Rewrite items exist; a failing shared suite is separately reported.
    const rewriteItems = grammarItems.filter((item) => item.step === 'Rewrite');
    if (!rewriteItems.length) addMissing(missing, week, 'Rewrite evaluation cases', `W${week}-rewrite`, 'no Rewrite item is available for the shared evaluation cases');

    // A natural-speed recording is an actual authored/reviewed asset, not a
    // speed-control setting or an unreleased production trial. Never query or
    // change the live audio release state from this check.
    const speakingConfig = speakingWeeks.get(week);
    const audioCandidates = [
      detail.speaking?.audioUrl,
      ...((speakingConfig?.modelParts ?? []).map((part) => part.audioUrl)),
    ].filter(hasText);
    const localAudioExists = audioCandidates.some((url) => url.startsWith('/') && existsSync(resolve(ROOT, `public${url}`)));
    if (!localAudioExists) addPending(pending, week, 'natural-speed audio', `W${week}-natural-audio`, 'B4', 'awaiting the natural-speed audio work; an unreleased trial does not count');

  }

  return { missing, pending, warnings, errors, statuses: statusRows, knownWeeks: [...knownWeeks].sort((a, b) => a - b) };
}

export function hasReadyWeekFailures(audit, checkResults = []) {
  const statusByWeek = new Map(audit.statuses.map(({ week, status }) => [week, status]));
  return audit.errors.length > 0
    || audit.missing.some(({ week }) => statusByWeek.get(week) === 'ready')
    || checkResults.some((check) => !check.ok);
}

export function formatWeekContentReport(audit, checkResults = []) {
  const statusByWeek = new Map(audit.statuses.map(({ week, status }) => [week, status]));
  const ready = audit.knownWeeks.filter((week) => statusByWeek.get(week) === 'ready');
  const pilot = audit.knownWeeks.filter((week) => statusByWeek.get(week) === 'pilot');
  const drafts = audit.knownWeeks.filter((week) => statusByWeek.get(week) === 'draft');
  const readyMissing = audit.missing.filter(({ week }) => statusByWeek.get(week) === 'ready');
  const pilotMissing = audit.missing.filter(({ week }) => statusByWeek.get(week) === 'pilot');
  const draftMissing = audit.missing.filter(({ week }) => statusByWeek.get(week) === 'draft');
  const lines = [
    '# Week content readiness report',
    '',
    `Generated: ${new Date().toISOString()}`,
    '',
    `- Ready weeks: ${ready.length}; missing checklist items (failures): ${readyMissing.length}.`,
    `- Pilot weeks: ${pilot.length}; missing checklist items (warnings): ${pilotMissing.length}.`,
    `- Draft weeks: ${drafts.length}; missing checklist items (warnings): ${draftMissing.length}.`,
    `- Pending dependencies (not failures): ${audit.pending.length}.`,
    `- Status/data errors: ${audit.errors.length}.`,
    '',
    '## Missing items by week, section and item ID',
    '',
  ];
  if (!audit.missing.length) lines.push('No checklist items are missing.');
  for (const week of audit.knownWeeks) {
    const weekMissing = audit.missing.filter((item) => item.week === week);
    if (!weekMissing.length) continue;
    const status = statusByWeek.get(week) ?? 'unclassified';
    lines.push(`### Week ${week} — ${status}${status === 'draft' || status === 'pilot' ? ' (warning)' : ''}`);
    for (const item of weekMissing) lines.push('- **' + item.section + '** · `' + item.itemId + '` — ' + item.detail);
    lines.push('');
  }
  const releaseSections = new Set(Object.values(RELEASE_RULE_SECTIONS));
  const toFix = audit.missing.filter((item) => releaseSections.has(item.section) && statusByWeek.get(item.week) !== 'ready');
  if (toFix.length) {
    lines.push('## To fix before release (Task 49 content rules; not CI failures for these weeks)', '');
    for (const item of toFix) lines.push(`- Week ${item.week} · **${item.section}** · \`${item.itemId}\` — ${item.detail}`);
    lines.push('');
  }
  if (audit.warnings?.length) {
    lines.push('## Content rule 2.4 warnings (never failures)', '');
    for (const item of audit.warnings) lines.push(`- Week ${item.week} · \`${item.itemId}\` — ${item.detail}`);
    lines.push('');
  }
  if (audit.pending.length) {
    lines.push('## Pending work (not failures)', '');
    for (const week of audit.knownWeeks) {
      const weekPending = audit.pending.filter((item) => item.week === week);
      if (!weekPending.length) continue;
      lines.push(`### Week ${week}`);
      for (const item of weekPending) lines.push(`- **${item.section}** · \`${item.itemId}\` — pending: ${item.dependency}; ${item.detail}`);
      lines.push('');
    }
  }
  if (audit.errors.length) {
    lines.push('## Status/data errors', '', ...audit.errors.map((error) => `- ${error}`), '');
  }
  if (checkResults.length) {
    lines.push('## Reused checks', '');
    for (const check of checkResults) lines.push('- ' + (check.ok ? 'PASS' : 'FAIL') + ' — `' + check.label + '`' + (check.ok ? '' : `\n  ${check.output.trim().replaceAll('\n', '\n  ')}`));
    lines.push('');
  }
  lines.push('## Checklist sections', '', ...CHECKLIST_SECTIONS.map((section) => `- ${section}`), '');
  return lines.join('\n');
}

function getData() {
  return {
    syllabus: loadJson('two-stage-syllabus.json'),
    statuses: loadJson('week-content-status.json'),
    details: weekDetails,
    vocabulary: vocabularyExercises,
    reading: readingSupport,
    listening: listeningSupport,
    writingSupport: loadJson('assessments.json'),
    speakingSupport,
    speakingRoutes,
    vocabReview: vocabularyReview,
    vocabSentences: vocabularySentences,
    inputDetailReview: JSON.parse(readFileSync(resolve(ROOT, 'lib/curriculum/input-detail-review.json'), 'utf8')),
    inputReasons: JSON.parse(readFileSync(resolve(ROOT, 'lib/curriculum/input-reasons.json'), 'utf8')),
    pronunciation: loadJson('pronunciation-weeks-01-32.json'),
    ipaDictionary: loadJson('british-ipa-words.json'),
    writingBank: loadJson('writing-lab-bank-draft.json'),
  };
}

function runReusedChecks() {
  const checks = [
    { label: 'check-vocabulary-examples', command: process.execPath, args: ['scripts/check-vocabulary-examples.mjs'] },
    { label: 'validate:details', command: 'npm', args: ['run', 'validate:details'] },
    { label: '#129 target/reason checks and Rewrite eval cases', command: process.execPath, args: ['--test', 'tests/unit/vocabulary-exercises.test.mjs', 'tests/unit/vocabulary-target-check.test.mjs', 'tests/unit/review-fix-feedback.test.mjs', 'tests/unit/rewrite-feedback-evals.test.mjs'] },
    { label: 'typed grammar hints and contraction keys (shared all-week gate)', command: process.execPath, args: ['--test', 'tests/unit/grammar-marking-content.test.mjs'] },
    { label: '#140 learner-feedback content rules (all weeks, incl. future bundles)', command: process.execPath, args: ['--test', 'tests/unit/learner-feedback-content.test.mjs'] },
    { label: '#30 speaking feedback rules, verbatim settings and pronunciation content', command: process.execPath, args: ['--test', 'tests/unit/speaking-feedback.test.mjs', 'tests/unit/speaking-verbatim.test.mjs', 'tests/unit/speaking-corrections.test.mjs', 'tests/unit/speaking-pronunciation.test.mjs'] },
  ];
  return checks.map(({ label, command, args }) => {
    try {
      const output = execFileSync(command, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return { label, ok: true, output };
    } catch (error) {
      return { label, ok: false, output: `${error.stdout ?? ''}${error.stderr ?? ''}${error.message ?? ''}` };
    }
  });
}

function writeSummary(report, reportPath, audit, checkResults) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const countStatus = (status) => audit.knownWeeks.filter((week) => audit.statuses.find((row) => row.week === week)?.status === status).length;
  const countMissing = (status) => audit.missing.filter(({ week }) => audit.statuses.find((row) => row.week === week)?.status === status).length;
  const readyCount = countStatus('ready');
  const readyFailures = countMissing('ready');
  const pilotWarnings = countMissing('pilot');
  const draftWarnings = countMissing('draft');
  const overview = `## Week content check\n\n- Ready weeks: ${readyCount}\n- Missing ready-week items (failures): ${readyFailures}\n- Pilot warnings: ${pilotWarnings}\n- Draft warnings: ${draftWarnings}\n- Pending dependencies (not failures): ${audit.pending.length}\n- Reused checks passed: ${checkResults.filter((check) => check.ok).length}/${checkResults.length}\n- Full report artifact: ${reportPath}\n\n`;
  writeFileSync(summaryPath, `${overview}${report}`, { flag: 'a' });
}

function run() {
  const reportPath = resolve(ROOT, process.argv[2] ?? DEFAULT_REPORT);
  const audit = auditWeekContent(getData());
  const checkResults = runReusedChecks();
  const report = formatWeekContentReport(audit, checkResults);
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, report);
  writeSummary(report, reportPath.replace(`${ROOT}/`, ''), audit, checkResults);
  console.log(`Week content report: ${reportPath}`);
  console.log(`Ready-week failures: ${audit.missing.filter(({ week }) => audit.statuses.find((row) => row.week === week)?.status === 'ready').length}`);
  console.log(`Pilot warnings: ${audit.missing.filter(({ week }) => audit.statuses.find((row) => row.week === week)?.status === 'pilot').length}`);
  console.log(`Draft warnings: ${audit.missing.filter(({ week }) => audit.statuses.find((row) => row.week === week)?.status === 'draft').length}`);
  console.log(`Pending dependencies (not failures): ${audit.pending.length}`);
  console.log(`Content rule 2.4 warnings: ${audit.warnings.length}`);
  for (const check of checkResults) console.log(`${check.ok ? 'PASS' : 'FAIL'} ${check.label}`);
  if (audit.errors.length) for (const error of audit.errors) console.error(`ERROR ${error}`);
  if (hasReadyWeekFailures(audit, checkResults)) process.exitCode = 1;
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invoked) run();
