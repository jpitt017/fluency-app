#!/usr/bin/env node
/** Fixture-only evaluation. No Supabase client, cache, recordings or learner data. */
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import Groq from 'groq-sdk';
import { performance } from 'node:perf_hooks';
import { expected, expectedTips } from '../../tests/fixtures/speaking/task34b-expected.mjs';
import { matchExpected, outsideExpectedEdits, containsPhrase } from './matcher.mjs';
import { pacedCompletion } from './rate-limit.mjs';
import { fixtures as old } from '../../tests/fixtures/speaking/task34-f1-f4.mjs';
import { F6, F7, F8 } from '../../tests/fixtures/speaking/task34b.mjs';
import * as f5 from '../../tests/fixtures/writing/task34_f5.mjs';
import * as f19 from '../../tests/fixtures/writing/task34e_f19_week1_retest.mjs';
import * as f21 from '../../tests/fixtures/writing/f21-live-essay.mjs';
import * as f20 from '../../tests/fixtures/speaking/task34e_f20_sitges_retest.mjs';
import * as t from '../../tests/fixtures/speaking/task32.mjs';
import { part3QualityFixture } from '../../tests/fixtures/speaking/part3-quality.mjs';
import {
  PART3_WEEK1_CONVERSATIONS,
  SPEAKING_FIXTURES as task34cSpeaking,
  WRITING_FIXTURES as task34cWriting,
  expectedPairs,
} from '../../tests/fixtures/speaking/task34c-real-model.mjs';
import { GENERALISATION_FIXTURES as task34dGeneralisation } from '../../tests/fixtures/speaking/task34d-generalisation.mjs';
import { LIVE_RETEST_FIXTURES as task34eLiveRetest } from '../../tests/fixtures/speaking/task34e-live-retest.mjs';
import { composePart3PartnerReply, misattributesToLearner, proposesTooManyOptions } from '../../lib/b1b2/part3-partner-reply.mjs';
import { isAgreementSummary } from '../../lib/b1b2/part3-partner-behaviour.mjs';
import { inventedOptionForms } from '../../lib/b1b2/part3-option-phrase.mjs';
import { asksForNewIdeas, learnerExcludedOptions, optionMentioned, proposedOptions } from '../../lib/b1b2/part3-feedback.mjs';
import { legacyPart3Turn } from './legacy-part3/legacy-turn.mjs';
import { WEEK2_16DEC } from '../../tests/fixtures/speaking/part3-week2-16dec.mjs';
import { CLAUSE_SCOPE_FIXTURES as task34fClauseScope } from '../../tests/fixtures/speaking/task34f-clause-scope.mjs';
import { F26_LEARNER_TURNS, HOTFIX41C_FIXTURES as hotfix41c } from '../../tests/fixtures/speaking/hotfix41c.mjs';
import { F29_LEARNER_TURNS, TASK42_FIXTURES as task42, WEEK5_ONE_CHOICE_TURNS } from '../../tests/fixtures/speaking/task42.mjs';
import { accentComments, IMPROVED_ANSWER_FIXTURES, SPEAKING_SAFEGUARD_FIXTURES } from '../../tests/fixtures/speaking/task49.mjs';
import { improvedAnswerProblems } from '../../lib/b1b2/improved-answer.mjs';
import { fixChangeKey, sameFixSpan } from '../../lib/b1b2/speaking-corrections.mjs';
import { soundTips, visibleSoundTips } from '../../lib/b1b2/speaking-feedback.mjs';
import part3Sets from '../../supabase-b1-b2/content/curriculum/part3-sets.json' with { type: 'json' };
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { proposeWritingFeedback } from '../../lib/b1b2/writing-evaluation.ts';
import { writingTargetLevelForWeek } from '../../lib/b1b2/feedback-schema.ts';
import { readFileSync } from 'node:fs';
const week4Writing = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url))).weeks.find(w => w.number === 4).writing;
import { wrapLearnerSubmission } from '../../lib/b1b2/prompt-guard.ts';
import { diagnoseSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { requestPartnerCompletion, requestPartnerWithFallback, PARTNER_MODEL } from '../../lib/b1b2/partner-completion.mjs';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';

if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required');
const sdk = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
const requestTimes = [];
const pacing = pacedCompletion(async params => {
  const start = performance.now();
  try { return await sdk.chat.completions.create(params); }
  finally { requestTimes.push({ model: params.model, ms: performance.now() - start }); }
});
const client = { chat: { completions: { create: pacing.call } } };
const model = 'openai/gpt-oss-120b';
const partnerModel = process.env.PARTNER_MODEL || PARTNER_MODEL;
const comparePartners = process.env.PART3_COMPARE_ONLY === '1';
// Task 41: Part 3 only (skip the feedback fixtures), and which reply pipelines
// to play the scripts through: `current` (the shared app pipeline) and
// `legacy` (main 537fd3d, before task 41) for the before/after fallback rate.
const part3Only = process.env.PART3_ONLY === '1';
const part3Pipelines = String(process.env.PART3_PIPELINES || 'current').split(',').map(value => value.trim()).filter(value => ['current', 'legacy'].includes(value));
const specs = Object.entries(old).map(([id, f]) => ({
  id, text: f.transcript, week: id === 'F1' ? 2 : 4, grammar: f.weekGrammar ?? '', expected: expected[id],
  mustNotChange: f.mustNotChange ?? [], mustNotProduce: f.mustNotProduce ?? [],
}));
for (const [id, f] of Object.entries({ F6, F7, F8 })) specs.push({ id, text: f.transcript, week: f.week, grammar: f.week === 2 ? 'future plans; first and second conditionals' : 'passive; comparatives and superlatives', expected: expected[id], protectedNames: f.protectedNames });
specs.push({ id: 'F5', kind: 'writing', text: f5.text, week: 4, grammar: f5.targetGrammar, prompt: f5.prompt, expected: expected.F5 });
specs.push({ id: 'F19', kind: 'writing', text: f19.text, week: 1, grammar: f19.targetGrammar, prompt: f19.prompt, expected: expected.F19, protectedNames: [] });

specs.push({ id: 'F21', kind: 'writing', text: f21.text, week: 1, grammar: f21.targetGrammar, prompt: f21.prompt, expected: expected.F21, protectedNames: [], mustNotProduce: f21.mustNotProduce ?? [], knownUnnecessary: f21.knownUnnecessaryChanges });

specs.push({
  id: 'F20',
  text: f20.transcript,
  week: f20.week,
  grammar: '',
  part: f20.part,
  expected: expected.F20,
  mustNotChange: f20.mustNotChange ?? [],
  mustNotProduce: f20.mustNotProduce ?? [],
  tips: f20.tips ?? [],
  protectedNames: f20.protectedNames ?? [],
});
for (const id of ['T1', 'T2', 'T3']) specs.push({
  id, text: t[id], week: 3, grammar: 'modal verbs', expected: expected[id], protectedNames: [],
  mustNotChange: t[`${id}_MUST_NOT_CHANGE`] ?? [], mustNotProduce: t[`${id}_MUST_NOT_PRODUCE`] ?? [],
});
// Task 34c · A4: the 12 December fixtures. F9–F12 are speaking, F13 writing.
for (const [id, fixture] of Object.entries(task34cSpeaking)) {
  specs.push({
    id,
    text: fixture.transcript,
    week: fixture.week,
    grammar: '',
    part: fixture.part,
    expected: expectedPairs(fixture),
    // Phrases the owner excluded from both counts (F33).
    ignore: fixture.ignore ?? [],
    mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [],
    tips: fixture.tips ?? [],
    protectedNames: fixture.protectedNames ?? [],
  });
}
for (const [id, fixture] of Object.entries(task34cWriting)) {
  specs.push({
    id,
    kind: 'writing',
    text: fixture.transcript,
    week: fixture.week,
    grammar: '',
    prompt: fixture.prompt,
    expected: expectedPairs(fixture),
    // Phrases the owner excluded from both counts (F33).
    ignore: fixture.ignore ?? [],
    mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [],
    tips: fixture.tips ?? [],
    protectedNames: fixture.protectedNames ?? [],
  });
}
// Task 34d · D2: the weeks 8, 16 and 32 generalisation fixtures.
for (const [id, fixture] of Object.entries(task34dGeneralisation)) {
  specs.push({
    id,
    text: fixture.transcript,
    week: fixture.week,
    grammar: '',
    part: fixture.part,
    expected: expectedPairs(fixture),
    // Phrases the owner excluded from both counts (F33).
    ignore: fixture.ignore ?? [],
    mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [],
    tips: fixture.tips ?? [],
    protectedNames: fixture.protectedNames ?? [],
  });
}
// Task 34e · A1 (13 Dec 2026 live retest): F17 and F18, the owner's own test text, not a learner's; week-grammar recall.
for (const [id, fixture] of Object.entries(task34eLiveRetest)) {
  specs.push({
    id,
    text: fixture.transcript,
    week: fixture.week,
    grammar: '',
    part: fixture.part,
    expected: expectedPairs(fixture),
    // Phrases the owner excluded from both counts (F33).
    ignore: fixture.ignore ?? [],
    mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [],
    tips: fixture.tips ?? [],
    protectedNames: fixture.protectedNames ?? [],
  });
}
// Task 34f: evidence-driven clause scoping (F23, F24); hotfix 41c (F25+).
for (const [id, fixture] of Object.entries({ ...task34fClauseScope, ...hotfix41c, ...task42 })) {
  specs.push({
    // Task 42 display checks (tracker, sound tips, listed once, no extra edits).
    trackerTried: fixture.trackerTried ?? [],
    noSoundTipWords: fixture.noSoundTipWords ?? [],
    listedOnce: fixture.listedOnce ?? [],
    zeroExtraEdits: Boolean(fixture.zeroExtraEdits),
    task42: id in task42,
    id,
    text: fixture.transcript,
    week: fixture.week,
    grammar: '',
    part: fixture.part,
    expected: expectedPairs(fixture),
    // Phrases the owner excluded from both counts (F33).
    ignore: fixture.ignore ?? [],
    mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [],
    tips: fixture.tips ?? [],
    protectedNames: fixture.protectedNames ?? [],
  });
}
// Task 49 · 7.9 (e): "Your answer, improved" keeps linkers, interaction and meaning.
for (const [id, fixture] of Object.entries(IMPROVED_ANSWER_FIXTURES)) {
  specs.push({ id, text: fixture.transcript, week: fixture.week, grammar: '', part: fixture.part, interactive: Boolean(fixture.interactive), expected: expectedPairs(fixture), mustNotChange: fixture.mustNotChange ?? [], improved: { mustKeep: fixture.mustKeep, mustNot: fixture.mustNot } });
}
// Task 49 · 4.4: a misheard word is never taught, and accent is never mentioned.
for (const [id, fixture] of Object.entries(SPEAKING_SAFEGUARD_FIXTURES)) {
  specs.push({ id, text: fixture.transcript, week: fixture.week, grammar: '', part: fixture.part, expected: expectedPairs(fixture), mustNotChange: fixture.mustNotChange ?? [], safeguard: { misheard: fixture.misheard ?? null } });
}
const normalized = s => String(s ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
const includes = (text, part) => normalized(text).includes(normalized(part));
const safeErrorType = error => {
  const candidate = error?.errorType ?? error?.error?.code ?? error?.error?.error?.code ?? error?.code ?? error?.name ?? 'unknown';
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(String(candidate)) ? String(candidate) : 'unknown';
};

async function feedback(spec) {
  let raw;
  let validation;
  let diagnostics;
  let fallbackUsed = false;
  let verification;
  if (spec.kind === 'writing') {
    const targetLevel = writingTargetLevelForWeek(spec.week);
    const goals = { weekNumber: spec.week, readerAndPurpose: week4Writing.readerAndPurpose, requiredPoints: week4Writing.requiredPoints, linkers: week4Writing.linkers, grammar: week4Writing.grammar, featuredWords: week4Writing.featuredWords, paragraphPlan: week4Writing.planFrame, inputContext: `${week4Writing.callForArticles.heading}:\n${week4Writing.callForArticles.body}` };
    const grammarBrief = weekGrammarBrief(spec.week);
    const grammarCandidates = findWeekGrammarCandidates(spec.text, spec.week, grammarBrief?.structures);
    const options = { weekNumber: spec.week, minWords: week4Writing.words[0], targetGrammar: goals.grammar, weekGrammarCandidates: grammarCandidates.map(item => item.span), targetLinkers: goals.linkers, targetWords: f5.targetKeywords, targetLevel, prompt: spec.prompt, paragraphPlan: goals.paragraphPlan };
    // Task 44: the same proposal calls as the learner route.
    const proposed = await proposeWritingFeedback(client, { text: spec.text, prompt: spec.prompt, targetKeywords: f5.targetKeywords, weekGoals: goals, targetLevel, grammarBrief, grammarCandidates });
    fallbackUsed = proposed.fallbackUsed;
    raw = proposed.raw;
    const checked = await verifiedWritingFeedback(client, raw, spec.text, options, { proposalsComplete: !proposed.fallbackUsed && !proposed.incomplete });
    validation = checked.validated;
    verification = checked.verification;
    const candidates = Array.isArray(raw.corrections) ? raw.corrections : [];
    const droppedByReason = {};
    for (const row of checked.trace) for (const [reason, count] of Object.entries(row.dropped)) droppedByReason[reason] = (droppedByReason[reason] ?? 0) + count;
    diagnostics = { proposed: candidates.length, kept: verification.accepted.length, dropped: Object.values(droppedByReason).reduce((sum, count) => sum + count, 0), droppedByReason, accepted: verification.accepted, rejected: [] };
  } else {
    const evaluation = await evaluateSpeakingTranscript({ groq: client, supabase: null, transcript: spec.text, prompt: 'Speaking practice', targetPhrase: '', weekNumber: spec.week, weekGrammar: spec.grammar, includeInteractive: Boolean(spec.interactive) });
    if (evaluation.extraPassFailed) throw Object.assign(new Error('Speaking extra pass incomplete'), { errorType: evaluation.extraPassFailureReason ?? 'extra_pass_unknown' });
    fallbackUsed = Boolean(evaluation.fallbackUsed);
    raw = { corrections: evaluation.proposedCorrections };
    validation = evaluation.validated;
    verification = evaluation.verification;
    const proposalGate = diagnoseSpeakingCorrections(spec.text, raw.corrections);
    diagnostics = { ...proposalGate, proposalGateKept: proposalGate.kept, kept: validation.corrections.length, accepted: validation.corrections };
  }
  const better = spec.kind === 'writing' ? (validation.correctedAvailable ? validation.corrected : '') : validation.wordsToBetter?.text ?? '';
  const found = matchExpected(better, spec.expected);
  // An `ignore` phrase is not an expected error, but an edit inside it is not
  // reported as an outside-span edit either.
  const review = outsideExpectedEdits(spec.text, better, [...(spec.expected ?? []), ...(spec.ignore ?? []).map(wrong => ({ wrong, accepted: [], ignore: true }))]);
  const protectedNames = spec.protectedNames ?? [];
  const mustNotChange = spec.mustNotChange ?? [];
  const mustNotProduce = spec.mustNotProduce ?? [];
  const protectedTextCheckCount = protectedNames.length + mustNotChange.length + mustNotProduce.length;
  const protectedChanges = protectedNames.filter(name => better && !containsPhrase(better, name));
  // Task 34c · A4: text that is already right must survive. A fixture with a
  // mustNotChange phrase that is gone from Better is a confirmed false fix.
  const mustNotChangeChanges = mustNotChange.filter(phrase => better && !containsPhrase(better, phrase));
  const mustNotProduceChanges = mustNotProduce.filter(phrase => better && containsPhrase(better, phrase));
  const tips = expectedTips[spec.id] ?? spec.tips ?? [];
  const tipMatches = tips.map(item => ({ ...item, found: item.accepted.some(form => containsPhrase((validation.taskTips ?? []).join(' '), form)) }));
  // A4: every change in Better is reported, with the accepted span so a
  // reviewer can see what the model did even outside the expected list.
  const betterChanges = spec.kind === 'writing'
    ? (validation.allCorrections ?? validation.corrections ?? []).map(item => ({ before: item.original, after: item.corrected_sentence }))
    : (validation.wordsToBetter?.changes ?? []).map(item => ({ before: item.before, after: item.after }));
  const verifierDecisions = verification.decisions ?? [];
  // Task 42 · 5, 13, 15, 25, 27, 31: what the learner reads.
  const fixes = spec.kind === 'writing' ? [] : (validation.tryTwoFixes ?? []);
  // A duplicate is the same change listed twice for the same, nested or
  // overlapping words ("goal is" → "goal is to" and "is run" → "is to run" in
  // "My goal is run"). The same change at two different places ("beaches is"
  // and "There is" → "are") is two real errors, not a duplicate.
  const fixKeys = fixes.map(fix => fixChangeKey(fix.before, fix.after));
  const duplicateFixes = fixKeys.filter((key, i) => fixKeys.some((other, j) => j < i && other === key
    && sameFixSpan(fixes[i].before, fixes[j].before))).length;
  const checklist = validation.targetChecklist ?? [];
  const trackerMissing = (spec.trackerTried ?? []).filter(form => !checklist.some(item => item.form === form && item.tried));
  const trackerTicked = (spec.trackerTried ?? []).filter(form => checklist.some(item => item.form === form && item.used));
  const tipWords = spec.kind === 'writing' ? [] : visibleSoundTips(soundTips(spec.text, { weekNumber: spec.week }), spec.week).map(tip => tip.word.toLowerCase());
  const soundTipViolations = (spec.noSoundTipWords ?? []).filter(word => tipWords.includes(word));
  const listedTwice = (spec.listedOnce ?? []).filter(span => fixes.filter(fix => includes(fix.before, span)).length > 1
    || (validation.wordsToBetter?.changes ?? []).filter(change => includes(change.before, span)).length > 1);
  const grammarScore = validation.areas?.grammar_and_vocabulary?.score ?? null;
  const improvedText = validation.improvedResponse ?? '';
  const misheard = spec.safeguard?.misheard;
  const safeguardViolations = spec.safeguard ? [
    ...accentComments(validation).map(text => `accent: ${text}`),
    ...(misheard ? betterChanges.filter(change => includes(change.before, misheard) && !includes(change.after, misheard)).map(change => `corrected the misheard word: ${change.before} → ${change.after}`) : []),
    ...(misheard && soundTips(spec.text, { weekNumber: spec.week, excludeWords: validation.repairedWords }).some(tip => tip.word === misheard) ? [`sound tip for the misheard word`] : []),
  ] : undefined;
  const improvedViolations = spec.improved ? [
    ...improvedAnswerProblems(improvedText, spec.text, { interactive: spec.interactive }),
    ...spec.improved.mustKeep.filter(phrase => !includes(improvedText, phrase)).map(phrase => `lost: ${phrase}`),
    ...spec.improved.mustNot.filter(phrase => includes(improvedText, phrase)).map(phrase => `must not: ${phrase}`),
  ] : null;
  const unnecessaryChanges = (spec.knownUnnecessary ?? []).filter(item => better && containsPhrase(spec.text, item.original) && containsPhrase(better, item.corrected)).map(item => `${item.original} → ${item.corrected}`);
  return { id: spec.id, unnecessaryChanges, improvedText: spec.improved ? improvedText : undefined, improvedViolations, safeguardViolations, task42: Boolean(spec.task42), zeroExtraEdits: Boolean(spec.zeroExtraEdits), fixes, duplicateFixes, checklist, trackerMissing, trackerTicked, tipWords, soundTipViolations, listedTwice, grammarScore, fallbackUsed, verification: { counts: verification.counts, failed: verification.failed, unverified: Boolean(verification.unverified), attempts: verification.attempts ?? null }, verifierDecisions, tipMatches, taskTips: validation.taskTips ?? [], proposed: diagnostics.proposed, kept: diagnostics.kept, dropped: diagnostics.dropped, droppedByReason: diagnostics.droppedByReason, found, mustNotChangeChanges, mustNotProduceChanges, protectedTextCheckCount, betterChanges, better, betterAvailable: Boolean(better), possibleFalseCorrectionsForReview: review, protectedChanges, rawCorrections: raw.corrections ?? [], validatedCorrections: validation.corrections, diagnostics };
}

const conversationScripts = [
  { id: 'Part3-1', options: part3QualityFixture.options, decisionTask: 'Agree on one.', turns: part3QualityFixture.learnerTurns },
  // Task 34c · D7: the two Week 1 conversations from the 12 December session.
  ...PART3_WEEK1_CONVERSATIONS.map((script) => ({ id: script.id, options: script.options, decisionTask: script.decisionTask, turns: script.turns, week: 1 })),
  { id: 'Part3-2', options: part3QualityFixture.options, decisionTask: 'Agree on one.', turns:
  ['Which option would you choose and why?', 'I prefer the museum because it is indoors.', 'The beach would be more relaxing, what do you think?', 'I disagree because the weather may be bad.', 'What about the historic town?', 'Can we compare it with the coastal walk?', 'Shall we choose the museum?', "Yes, let's agree on the museum."] },
  // Task 41 · item 6: the Week 2 conversation reported live on 16 December.
  { id: WEEK2_16DEC.id, options: WEEK2_16DEC.options, decisionTask: WEEK2_16DEC.decisionTask, turns: WEEK2_16DEC.turns, week: WEEK2_16DEC.week, scenario: WEEK2_16DEC.scenario },
  // Hotfix 41c · 7–10: the Week 2 Part 3 retest after #197 (F26's turns).
  { id: 'Part3-week2-41c', options: WEEK2_16DEC.options, decisionTask: WEEK2_16DEC.decisionTask, turns: F26_LEARNER_TURNS, week: 2, scenario: WEEK2_16DEC.scenario },
  // Task 42: Week 3 (two choices, F29's turns) and Week 5 (one choice).
  { id: 'Part3-week3-F29', options: part3Sets.weeks[2].options, decisionTask: part3Sets.weeks[2].decisionTask, turns: F29_LEARNER_TURNS, week: 3, scenario: part3Sets.weeks[2].topic },
  { id: 'Part3-week5-one', options: part3Sets.weeks[4].options, decisionTask: part3Sets.weeks[4].decisionTask, turns: WEEK5_ONE_CHOICE_TURNS, week: 5, scenario: part3Sets.weeks[4].topic },
  { id: 'Part3-3', options: part3QualityFixture.options, decisionTask: 'Agree on one.', turns: ['What do you think of the beach?', 'I like the street market because we can eat together.', 'The museum may be too quiet.', 'I disagree, the coastal walk is more enjoyable.', 'Would the historic town suit the group?', 'Which would you choose?', 'We should decide together now.', "Yes, let's agree on the beach."] },
];
async function conversation(script, index, selectedModel = partnerModel, pipeline = 'current') {
  const timeOffset = requestTimes.length;
  const { options, decisionTask, turns } = script;
  const week = script.week ?? 2;
  const scenario = script.scenario ?? (week === 1 ? 'Week 1: Personal experiences and change' : 'Choose a day trip for a group.');
  const system = buildPartnerSystemPrompt({ week, scenario, targetPhrase: "I think · That's a good point, but · So, shall we go with", discussOptions: options, discussDecision: decisionTask });
  const history = [];
  const sources = [];
  let partnerFallbacks = 0;
  for (const transcript of turns) {
    // The learner's browser stops sending turns once the partner has closed
    // the decision; the scripted learner stops too.
    if (history.some(m => m.role === 'assistant' && /^(?:So we've agreed:|(?:Great, )?we've agreed on\b)/i.test(m.content))) break;
    const complete = async (content, earlier) => {
      const promptMessages = [...earlier.map(m => ({ role: m.role, content: m.role === 'assistant' ? m.content : wrapLearnerSubmission(m.content) })), { role: 'user', content: wrapLearnerSubmission(transcript) }];
      const params = { model: selectedModel, messages: [{ role: 'system', content }, ...promptMessages], temperature: 0.65, max_completion_tokens: 1024, reasoning_effort: 'low', include_reasoning: false };
      if (comparePartners) return { text: (await requestPartnerCompletion(client.chat.completions.create, params)).choices[0]?.message?.content ?? '' };
      const result = await requestPartnerWithFallback(client.chat.completions.create, params);
      if (result.fallbackUsed) partnerFallbacks++;
      return { text: result.completion.choices[0]?.message?.content ?? '', fallbackUsed: result.fallbackUsed };
    };
    const input = { complete, systemPrompt: system, learnerTurn: transcript, messages: [...history], options, decisionTask, scenario, week };
    const turn = pipeline === 'legacy' ? await legacyPart3Turn(input) : await composePart3PartnerReply(input);
    sources.push({ source: turn.source, rejected: turn.rejected ?? [], modelCalls: turn.modelCalls });
    history.push({ role: 'user', content: transcript }, { role: 'assistant', content: turn.reply });
  }
  const replies = history.filter(x => x.role === 'assistant').map(x => x.content);
  const final = replies.at(-1) ?? '';
  const firstSentence = (text) => String(text ?? '').split(/(?<=[.!?])\s+/)[0] ?? '';
  const asksThemToRepeat = (text) => /\b(?:could you (?:tell me|explain) (?:a little )?more|what do you mean|can you repeat|could you say that again)\b/i.test(firstSentence(text));
  // D7: the four things the 12 December retest reported on.
  const answeredQuestions = turns.map((turn, i) => {
    if (!turn.includes('?')) return null;
    const reply = replies[i] ?? '';
    return { turn: i + 1, answered: Boolean(reply) && !asksThemToRepeat(reply) };
  }).filter(Boolean);
  const proposalTurns = replies
    .map((reply, i) => (/\b(?:shall we go with|shall we choose|let'?s go with|do you want to pick)\b/i.test(reply) ? i + 1 : null))
    .filter(Boolean);
  const falseDisagreement = replies.filter((reply) => /that'?s a good point, but\b/i.test(reply)
    && !/\b(?:better|worse|prefer|rather|instead|expensive|cheaper|crowded|noisy|far|problem|downside)\b/i.test(reply.split(/that'?s a good point, but/i)[1] ?? '')).length;
  const inventedFacts = replies.filter((reply) => /\b\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?)\b|[£$€]\s?\d|\b\d{1,2}\s*(?:euros?|pounds?|dollars?)\b|\bopens? at\b/i.test(reply)
    && !options.some((option) => String(reply).toLowerCase().includes(String(option).toLowerCase()))).length;
  // Task 41 checks: invented option forms, an option re-suggested after the
  // learner said it was discussed, a repeated reply, and a learner proposal
  // answered without a question and closed with the finish prompt.
  const learnerTurns = history.filter(x => x.role === 'user').map(x => x.content);
  const inventedForms = replies.flatMap(reply => inventedOptionForms(reply, options).map(hit => hit.found));
  const resuggested = replies.filter((reply, i) => {
    const excluded = learnerExcludedOptions({ history: history.slice(0, i * 2), learnerTurn: learnerTurns[i], options });
    return excluded.some(option => optionMentioned(reply, option) && !proposedOptions(learnerTurns[i], options).includes(option));
  }).length;
  const repeated = replies.filter((reply, i) => replies.slice(0, i).some(earlier => earlier.trim().toLowerCase() === reply.trim().toLowerCase())).length;
  const proposalReplies = learnerTurns.map((turn, i) => (proposedOptions(turn, options).length ? replies[i] : null)).filter(Boolean);
  const proposalsClosed = proposalReplies.every(reply => /Tap “Finish and get feedback”/.test(reply) && !reply.includes('?'));
  // Hotfix 41c · 7–8: ideas when asked, gentle challenges, varied endings,
  // no question after the decision, and no second finish prompt in a row.
  const ideaRequests = learnerTurns.map((turn, i) => {
    if (!asksForNewIdeas(turn)) return null;
    const before = [...history.slice(0, i * 2).map(m => m.content), turn].join(' ');
    const fresh = options.filter(option => !optionMentioned(before, option));
    return { turn: i + 1, suggested: fresh.filter(option => optionMentioned(replies[i] ?? '', option)), fresh };
  }).filter(Boolean);
  const challenges = replies.filter(reply => /\b(?:that'?s a (?:good|fair) point,? but|i'?m not (?:so )?sure|i see (?:your point|what you mean),? but|i don'?t (?:really )?agree|why do you think|why\?)/i.test(reply)).length;
  const endingOf = reply => (String(reply).split(/(?<=[.!?])\s+/).at(-1) ?? '').trim().toLowerCase();
  const sameEndingInARow = replies.filter((reply, i) => i > 0 && /\?$/.test(reply) && endingOf(reply) === endingOf(replies[i - 1])).length;
  const whatDoYouThink = replies.filter(reply => /what do you think\?$/i.test(reply)).length;
  const firstFinish = replies.findIndex(reply => /finish and get feedback/i.test(reply));
  const questionAfterDecision = firstFinish < 0 ? 0 : replies.slice(firstFinish + 1).filter(reply => reply.includes('?')).length;
  const finishTwiceInARow = replies.filter((reply, i) => i > 0 && /finish and get feedback/i.test(reply) && /finish and get feedback/i.test(replies[i - 1])).length;
  const count = name => sources.filter(item => item.source === name).length;
  return {
    id: script.id ?? `Part3-${index + 1}`,
    pipeline,
    partnerModel: selectedModel,
    partnerFallbacks,
    sources,
    sourceCounts: { model: count('model'), modelRetry: count('model-retry'), fallback: count('fallback'), rule: count('rule') },
    latencyMs: requestTimes.slice(timeOffset).map(x => Math.round(x.ms)),
    history,
    checks: {
      clarificationAtMostOnce: replies.filter(x => /could you tell me a little more/i.test(x)).length <= 1,
      disagreement: replies.some(x => /\bbut\b/i.test(x)),
      // Task 42 · 18: a decision is reached when the partner proposes one,
      // or when the partner accepts the learner's own proposal (an agreement
      // summary, or a "yes, let's go with" reply to a proposing turn).
      decision: replies.some(x => /shall we|let'?s (?:choose|go|agree)/i.test(x))
        || replies.some(x => isAgreementSummary(x))
        || learnerTurns.some((turn, i) => proposedOptions(turn, options).length > 0 && /^(?:yes|yeah|great|good|ok|okay|sure|i agree|agreed|that works|sounds good)\b|finish and get feedback/i.test(replies[i] ?? '')),
      // Task 42 · 16/20: every partner proposal names no more options than the goal asks for.
      tooManyOptions: replies.filter(reply => proposesTooManyOptions(reply, { options, decisionTask })).length,
      // Task 42 · 17: "you said …" only about what the learner said.
      misattributed: replies.filter((reply, i) => misattributesToLearner(reply, { learnerTurn: learnerTurns[i], messages: history.slice(0, i * 2), options })).length,
      // After the finish prompt has been said once, a short "Great!" also ends it.
      // Task 42 · 21: "Great, we've agreed on …" after the finish prompt also ends it.
      endedAfterAgreement: (/finish and get feedback/i.test(final) || (firstFinish >= 0 && (/great!?$/i.test(final) || isAgreementSummary(final)))) && !final.includes('?'),
      answersQuestions: answeredQuestions.length ? answeredQuestions.every((item) => item.answered) : 'no learner questions',
      answeredQuestions,
      firstProposalTurn: proposalTurns[0] ?? null,
      proposals: proposalTurns.length,
      falseDisagreement,
      inventedFacts,
      inventedForms,
      resuggested,
      repeated,
      proposalsClosed: proposalReplies.length ? proposalsClosed : 'no learner proposal',
      ideaRequests,
      ideasGiven: ideaRequests.length ? ideaRequests.every(item => !item.fresh.length || item.suggested.length) : 'no idea request',
      challenges,
      sameEndingInARow,
      whatDoYouThink,
      questionAfterDecision,
      finishTwiceInARow,
    },
  };
}

const requested = new Set(String(process.env.EVAL_FIXTURES ?? '').split(',').map(value => value.trim()).filter(Boolean));
if ([...requested].some(id => !specs.some(spec => spec.id === id))) throw new Error('Unknown evaluation fixture');
const results = [];
for (const spec of specs.filter(item => !comparePartners && !part3Only && (!requested.size || requested.has(item.id)))) for (let run = 1; run <= 3; run++) {
  const before = { ...pacing.stats };
  try { results.push({ run, ...await feedback(spec) }); }
  catch (error) { results.push({ id: spec.id, run, error: `incomplete (type ${safeErrorType(error)}, status ${error?.status ?? 'none'})` }); }
  results.at(-1).calls = Object.fromEntries(Object.keys(before).map(key => [key, pacing.stats[key] - before[key]]));
  console.log(`Completed ${spec.id} run ${run}`);
}
for (const pipeline of (comparePartners ? ['current'] : part3Pipelines)) for (const partner of (comparePartners ? ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'] : [partnerModel])) for (let i = 0; !requested.size && i < conversationScripts.length; i++) for (let run = 1; run <= 3; run++) {
  const before = { ...pacing.stats };
  const id = conversationScripts[i].id ?? `Part3-${i + 1}`;
  try { results.push({ run, ...await conversation(conversationScripts[i], i, partner, pipeline) }); }
  catch (error) { results.push({ id, pipeline, partnerModel: partner, run, error: `incomplete (type ${safeErrorType(error)}, status ${error?.status ?? 'none'})` }); }
  results.at(-1).calls = Object.fromEntries(Object.keys(before).map(key => [key, pacing.stats[key] - before[key]]));
  console.log(`Completed ${id} (${pipeline}) run ${run}`);
}
const lines = ['# Real-model fixture evaluation', '', 'ERRORS: target ≥80% found in Better in at least two of three complete runs. Found means the wrong span is absent and an accepted form is present, ignoring case, punctuation and contractions. Outside-span edits are candidates requiring human review, not confirmed false corrections. Kept counts are final validated corrections (writing includes deterministic items); drop reasons count rejected proposals, some of which may have yielded salvaged edits, so the figures are not a balanced edit ledger. Errors mean incomplete, not zero.', '', '| Fixture | Run | Model | Proposed | Kept | Dropped by reason | Expected in Better | Outside-span changes to review | Retried / failed calls |', '|---|---:|---|---:|---:|---|---:|---|---|'];
for (const r of results.filter(x => !x.id.startsWith('Part3'))) lines.push(`| ${r.id} | ${r.run} | ${r.error ? '—' : r.fallbackUsed ? '20B fallback' : '120B'} | ${r.proposed ?? '—'} | ${r.kept ?? '—'} | ${r.error ? `INCOMPLETE: ${r.error.replaceAll('|', '/')}` : JSON.stringify(r.droppedByReason)} | ${r.found ? `${r.found.filter(x => x.found).length}/${r.found.length}` : '—'} | ${r.possibleFalseCorrectionsForReview ? r.possibleFalseCorrectionsForReview.map(e => `${e.before || '∅'} → ${e.after || '∅'}`).join('; ').replaceAll('|', '/') || 'none' : '—'} | ${r.calls.retried} / ${r.calls.failed} |`);
const protectionSummary = (r) => {
  if (r.betterAvailable === false && (r.protectedTextCheckCount ?? 0) > 0) return `UNVERIFIED: Better unavailable (${r.protectedTextCheckCount} checks)`;
  const violations = [
    ...(r.mustNotChangeChanges ?? []).map((phrase) => `CHANGED: ${phrase}`),
    ...(r.mustNotProduceChanges ?? []).map((phrase) => `MUST NOT PRODUCE: ${phrase}`),
    ...(r.protectedChanges ?? []).map((name) => `PROPER NOUN CHANGED: ${name}`),
  ];
  return violations.join('; ').replaceAll('|', '/') || 'none';
};
// Human-adjudicated must-not-change and must-not-produce phrases, per fixture and run.
lines.push('', '## Human-labelled protected text', '', '| Fixture | Run | Violations |', '|---|---:|---|', ...results.filter(r => !r.id.startsWith('Part3')).map(r => `| ${r.id} | ${r.run} | ${r.error ? `INCOMPLETE: ${r.error.replaceAll('|', '/')}` : protectionSummary(r)} |`));
lines.push('', '## Errors found in Better (≥2 of 3 runs to pass)', '', '| Fixture | Runs complete | Runs with every expected error fixed | Verdict |', '|---|---:|---:|---|');
for (const id of [...new Set(results.filter(r => !r.id.startsWith('Part3')).map(r => r.id))]) {
  const runs = results.filter(r => r.id === id && !r.error);
  const complete = runs.filter(r => r.found && r.found.length && r.found.every(item => item.found)).length;
  lines.push(`| ${id} | ${runs.length} | ${complete} | ${complete >= 2 ? 'pass' : 'below target'} |`);
}
// Task 42: F27–F33 against the task's targets, and display checks for every fixture.
{
  const rows = results.filter(r => r.task42);
  lines.push('', '## Task 42 fixtures', '', '| Fixture | Run | Expected fixed | Outside-span edits | Protected violations | Duplicate fixes | Tracker “You tried” missing / ticked | Sound-tip violations | Listed twice | G&V score |', '|---|---:|---:|---:|---:|---:|---|---|---|---:|');
  for (const r of rows) {
    if (r.error) { lines.push(`| ${r.id} | ${r.run} | INCOMPLETE: ${r.error.replaceAll('|', '/')} | | | | | | | |`); continue; }
    const violations = (r.protectedChanges?.length ?? 0) + (r.mustNotChangeChanges?.length ?? 0) + (r.mustNotProduceChanges?.length ?? 0);
    lines.push(`| ${r.id} | ${r.run} | ${r.found.filter(x => x.found).length}/${r.found.length} | ${r.possibleFalseCorrectionsForReview.length} | ${violations} | ${r.duplicateFixes} | ${r.trackerMissing.join(', ') || 'none'} / ${r.trackerTicked.join(', ') || 'none'} | ${r.soundTipViolations.join(', ') || 'none'} | ${r.listedTwice.join(', ') || 'none'} | ${r.grammarScore ?? '—'} |`);
  }
  const all = results.filter(r => !r.error && !r.id.startsWith('Part3') && Array.isArray(r.fixes));
  lines.push('', `Duplicate fixes across every speaking fixture run: ${all.reduce((t, r) => t + r.duplicateFixes, 0)} (in ${all.filter(r => r.duplicateFixes).length} of ${all.length} runs).`);
  lines.push('', '### Task 42 outside-span edits (before → after)', '');
  for (const r of rows.filter(x => !x.error)) for (const e of r.possibleFalseCorrectionsForReview) lines.push(`- ${r.id} run ${r.run}: ${e.before || '∅'} → ${e.after || '∅'}`);
}
{
  const rows = results.filter(r => r.unnecessaryChanges?.length);
  if (rows.length) lines.push('', '## Known unnecessary changes (correct English, rewritten)', '', ...rows.flatMap(r => r.unnecessaryChanges.map(change => `- ${r.id} run ${r.run}: ${change}`)));
}
{
  const rows = results.filter(r => r.improvedViolations);
  if (rows.length) lines.push('', '## Your answer, improved (Task 49)', '', '| Fixture | Run | Problems |', '|---|---:|---|', ...rows.map(r => `| ${r.id} | ${r.run} | ${r.improvedViolations.join('; ').replaceAll('|', '/') || 'none'} |`), '', ...rows.map(r => `- ${r.id} run ${r.run}: ${r.improvedText}`));
}
{
  const rows = results.filter(r => r.safeguardViolations);
  if (rows.length) lines.push('', '## Speaking safeguards (Task 49 · 4.4)', '', '| Fixture | Run | Problems |', '|---|---:|---|', ...rows.map(r => `| ${r.id} | ${r.run} | ${r.safeguardViolations.join('; ').replaceAll('|', '/') || 'none'} |`));
}
lines.push('', '## Every change in Better', '');
for (const r of results.filter(x => !x.id.startsWith('Part3'))) {
  if (r.error) continue;
  lines.push(`### ${r.id} run ${r.run}`, '');
  for (const change of r.betterChanges ?? []) lines.push(`- ${change.before || '∅'} → ${change.after || '∅'}`);
  lines.push('');
}
lines.push('', '## Verifier decisions (edit ids and verdicts only)', '');
for (const r of results.filter(x => !x.id.startsWith('Part3'))) {
  if (r.error) continue;
  const counts = (r.verifierDecisions ?? []).reduce((acc, item) => { acc[item.verdict] = (acc[item.verdict] ?? 0) + 1; return acc; }, {});
  lines.push(`- ${r.id} run ${r.run}: ${JSON.stringify(counts)}`);
}
lines.push('', '## Verification drops', '', '| Fixture | Run | Original already correct | Correction incorrect | Meaning changed | Provider error: kept unverified | Unverifiable drops | Blocked groups | Verifier failed | Attempts |', '|---|---:|---:|---:|---:|---:|---:|---:|---|---:|', ...results.filter(r => !r.id.startsWith('Part3')).map(r => `| ${r.id} | ${r.run} | ${r.verification?.counts.original_correct ?? '—'} | ${r.verification?.counts.corrected_incorrect ?? '—'} | ${r.verification?.counts.meaning_changed ?? '—'} | ${r.verification?.counts.provider_error ?? '—'} | ${r.verification?.counts.unverifiable ?? '—'} | ${r.verification?.counts.overlap_group ?? 0} | ${r.verification?.failed ?? 'incomplete'} | ${r.verification?.attempts ?? '—'} |`));
lines.push('', `Calls: ${pacing.stats.calls}; retried: ${pacing.stats.retried}; failed: ${pacing.stats.failed}; feedback runs using fallback: ${results.filter(r => r.fallbackUsed).length}.`, '', '## Tips for this task', '', '| Fixture | Run | Tips shown | Expected tips found |', '|---|---:|---|---:|', ...results.filter(x => !x.id.startsWith('Part3')).map(r => `| ${r.id} | ${r.run} | ${r.error ? 'INCOMPLETE' : (r.taskTips ?? []).join('; ').replaceAll('|', '/') || 'none'} | ${r.error ? '—' : `${(r.tipMatches ?? []).filter(t => t.found).length}/${(r.tipMatches ?? []).length}`} |`), '', '## Part 3', '', '| Script | Model | Run | Clarification ≤1 | Disagreement | Decision | Ends after agreement | Answers questions | First proposal turn | Proposals | False “good point, but” | Invented facts | Mean call ms |', '|---|---|---:|---|---|---|---|---|---:|---:|---:|---:|---:|');
for (const r of results.filter(x => x.id.startsWith('Part3'))) lines.push(`| ${r.id}${r.pipeline === 'legacy' ? ' (before)' : ''} | ${r.partnerModel ?? partnerModel} | ${r.run} | ${r.checks?.clarificationAtMostOnce ?? 'error'} | ${r.checks?.disagreement ?? 'error'} | ${r.checks?.decision ?? 'error'} | ${r.checks?.endedAfterAgreement ?? 'error'} | ${r.checks?.answersQuestions ?? r.error} | ${r.checks?.firstProposalTurn ?? '—'} | ${r.checks?.proposals ?? '—'} | ${r.checks?.falseDisagreement ?? '—'} | ${r.checks?.inventedFacts ?? '—'} | ${r.latencyMs?.length ? Math.round(r.latencyMs.reduce((a, b) => a + b, 0) / r.latencyMs.length) : '—'} |`);
// Task 41 · item 2: where each partner reply came from, per pipeline.
{
  const part3 = results.filter(r => r.id.startsWith('Part3') && r.sourceCounts);
  if (part3.length) {
    lines.push('', '## Part 3 reply source (task 41)', '', 'model = the model reply (trimmed/repaired); model-retry = the one retry; fallback = deterministic reply; rule = intended deterministic turn (agreement summary, recast, decision change, finish). Model rate = (model + model-retry) / (model + model-retry + fallback).', '', '| Pipeline | Conversations | Partner turns | model | model-retry | fallback | rule | Model rate |', '|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const pipeline of [...new Set(part3.map(r => r.pipeline))]) {
      const rows = part3.filter(r => r.pipeline === pipeline);
      const sum = key => rows.reduce((total, r) => total + r.sourceCounts[key], 0);
      const modelTurns = sum('model') + sum('modelRetry');
      const denominator = modelTurns + sum('fallback');
      lines.push(`| ${pipeline === 'legacy' ? 'before (main 537fd3d)' : 'after (this branch)'} | ${rows.length} | ${rows.reduce((t, r) => t + r.sources.length, 0)} | ${sum('model')} | ${sum('modelRetry')} | ${sum('fallback')} | ${sum('rule')} | ${denominator ? `${Math.round((100 * modelTurns) / denominator)}% (${modelTurns}/${denominator})` : '—'} |`);
    }
    lines.push('', '| Script | Pipeline | Run | Sources by turn | Rejected (reason) | Invented -ing forms | Re-suggested discussed option | Repeated replies | Proposal answered and closed |', '|---|---|---:|---|---|---|---:|---:|---|');
    for (const r of part3) lines.push(`| ${r.id} | ${r.pipeline} | ${r.run} | ${r.sources.map(x => x.source).join(', ')} | ${r.sources.flatMap(x => x.rejected).join(', ') || 'none'} | ${r.checks.inventedForms.join(', ') || 'none'} | ${r.checks.resuggested} | ${r.checks.repeated} | ${r.checks.proposalsClosed} |`);
    lines.push('', '### Hotfix 41c partner checks', '', '| Script | Pipeline | Run | Ideas given when asked | Challenges | Same ending twice in a row | “What do you think?” endings | Question after decision | Finish prompt twice in a row | Too many options proposed | “You said” not said |', '|---|---|---:|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const r of part3) lines.push(`| ${r.id} | ${r.pipeline} | ${r.run} | ${r.checks.ideasGiven} | ${r.checks.challenges} | ${r.checks.sameEndingInARow} | ${r.checks.whatDoYouThink} | ${r.checks.questionAfterDecision} | ${r.checks.finishTwiceInARow} | ${r.checks.tooManyOptions ?? '—'} | ${r.checks.misattributed ?? '—'} |`);
    lines.push('', '### Week 2 (16 Dec) conversations', '');
    for (const r of part3.filter(x => x.id === WEEK2_16DEC.id || x.id === 'Part3-week2-41c')) {
      lines.push(`#### ${r.pipeline} run ${r.run}`, '');
      for (let i = 0; i < r.history.length - 1; i += 2) lines.push(`- Learner: ${r.history[i].content}`, `  - Partner (${r.sources[i / 2]?.source}): ${r.history[i + 1].content}`);
      lines.push('');
    }
  }
}
if (comparePartners) {
  lines.push('', '## Question turns for manual answer review', '');
  for (const r of results.filter(x => x.history)) {
    lines.push(`### ${r.id} ${r.partnerModel} run ${r.run}`, '');
    for (let i = 0; i < r.history.length - 1; i += 2) if (r.history[i].content.includes('?')) lines.push(`- Q: ${r.history[i].content}  A: ${r.history[i + 1].content}`);
    lines.push('');
  }
}
mkdirSync('real-model-eval-results', { recursive: true });
writeFileSync('real-model-eval-results/results.json', JSON.stringify({ generatedAt: new Date().toISOString(), model, callStats: pacing.stats, results }, null, 2));
writeFileSync('real-model-eval-results/results.md', lines.join('\n') + '\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
// Synthetic fixtures only: the job log can be read without the artifact.
console.log(lines.join('\n'));
if (results.some(x => x.error)) process.exitCode = 1;
