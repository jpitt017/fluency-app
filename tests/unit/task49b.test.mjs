/** Task 49, session B: wording, times and small fixes (one test per item). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DAILY_CAP } from '../../lib/b1b2/review-queue.mjs';
import { CONTACT_EMAIL } from '../../lib/contact.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { ADULT_COURSE_TEXT } from '../../lib/auth/adult-confirmation.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';
import { firstTalkCard, oneLineSpeakingFeedback, savedSpeakingFeedback, speakingWorkCards } from '../../lib/curriculum/portfolio-speaking.mjs';
import { britishWords } from '../../lib/b1b2/improved-answer.mjs';
import { simplifyToB1B2 } from '../../lib/b1b2/level-guard.mjs';
import { AI_TRIAL_LABEL, AI_VOICE_LABEL, resolveTrialAudio } from '../../lib/curriculum/listening-audio.ts';
import { WEEK_TASKS } from '../../lib/curriculum/week-tasks.mjs';
import { WEEK_PROGRESS_TASKS } from '../../lib/curriculum/week-progress-shape.mjs';
import { PACE_OPTIONS, studyPaceHours, weeklyGoalText } from '../../lib/curriculum/study-pace.mjs';
import { weekNotOpenText } from '../../lib/curriculum/dashboard-weeks.mjs';
import { visibleItems } from '../../lib/curriculum/grammar-branch.mjs';
import { VOCABULARY_STRESS } from '../../lib/curriculum/vocabulary-stress.mjs';
import { PRACTISE_ANYWAY_CARDS, tomorrowLabel } from '../../lib/b1b2/review-queue.mjs';
import { PLACEMENT_LEVELS, placementProgressKey, placementQuestionSet, readPlacementProgress, serialisePlacementProgress } from '../../lib/curriculum/placement-progress.mjs';
import { LEARNER_STORAGE_PREFIXES } from '../../lib/b1b2/data-deleted-elsewhere.mjs';
import { PARTICIPLE_GROUP_LABELS, participleGroupExample, PAST_PARTICIPLES } from '../../lib/curriculum/past-participles.mjs';
import { writingLabTasksForWeek } from '../../lib/curriculum/writing-lab-tasks.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const details = json('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');

test('7.1: every course player says the voice is AI', () => {
  assert.equal(AI_VOICE_LABEL, 'AI voice');
  assert.equal(AI_TRIAL_LABEL, 'AI voice (British)');
  for (const file of ['SpeakingModelPlayer', 'ShadowingLab']) assert.match(read(`components/b1b2/${file}.tsx`), /\{AI_VOICE_LABEL\}/, file);
});

test('7.13: the saved track length reaches the player', () => {
  const row = { week: 1, audio_url: 'https://x/a.mp3', source: 'ai-trial', released: true };
  assert.equal(resolveTrialAudio(1, [{ ...row, duration_seconds: '151.4' }]).durationSeconds, 151.4);
  assert.equal(resolveTrialAudio(1, [row]).durationSeconds, 0, 'an older row without a length still plays');
  assert.match(read('lib/curriculum/load-listening-audio.ts'), /duration_seconds/);
});

test('7.17: the practice checklist gives the real speaking time in every week', () => {
  const topics = read('supabase-b1-b2/content/curriculum/lab-topics.json') + read('supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json');
  assert.doesNotMatch(topics, /about a minute/);
  assert.match(topics, /60–90 seconds/);
  assert.match(read('src/app/labs/[tool]/page.tsx'), /Speak for 60–90 seconds\./);
});

test('7.18: 0.8× and 1×, and a linking example from the week’s own sentence', () => {
  const lab = read('components/b1b2/ShadowingLab.tsx');
  assert.match(lab, /PLAYBACK_RATES\.map/);
  assert.doesNotMatch(lab, /0\.85|turn_it_on/);
  const { weeks } = json('supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json');
  assert.equal(weeks.length, 32);
  for (const { week, model, linking } of weeks) {
    assert.match(linking, /^[A-Za-z]+_[A-Za-z]+$/, `week ${week}`);
    assert.ok(model.toLowerCase().includes(linking.replace('_', ' ').toLowerCase()), `week ${week}: ${linking}`);
  }
  assert.equal(weeks[0].linking, 'used_to');
});

test('7.2, 7.21, 7.22, 7.24, 7.67: the privacy page says who does what, in B1 English', () => {
  const privacy = read('src/app/privacy/page.tsx');
  assert.match(privacy, />In short</);
  for (const label of ['What we collect', 'How long we keep it', 'How to delete it']) assert.ok(privacy.includes(label), label);
  // The page follows the real setting: Groq is "the backup" only while Google comes first.
  assert.match(privacy, /googleFirst = transcriptionProvider\(process\.env\) === 'gemini'/);
  assert.match(privacy, /up to 55 days to check for misuse/);
  // The course audio comes from ElevenLabs, as the generator's own setting says.
  assert.match(read('scripts/lib/course-audio/tts.mjs'), /TTS_PROVIDER = 'elevenlabs'/);
  assert.match(privacy, /<strong>ElevenLabs:<\/strong> Made the course audio/);
  assert.doesNotMatch(privacy, /OpenAI/);
  // The app's own retention periods did not change.
  assert.match(privacy, /older than 12 months/);
  assert.match(privacy, /after 90 days without use/);
  assert.match(read('src/app/privacy/page.tsx'), /Last updated: 23 December 2026/);
  assert.match(read('src/app/terms/page.tsx'), /Last updated: 18 December 2026/);
  assert.match(privacy, /\{CONTROLLER_NAME\} is the data controller for Fluency Studio/);
  assert.match(privacy, /mailto:\$\{CONTACT_EMAIL\}/);
  assert.match(CONTACT_EMAIL, /^[^@\s]+@[^@\s]+\.[a-z]+$/);
  assert.doesNotMatch(privacy, /\[(?:name|email|controller)|TODO|placeholder/i, 'no placeholder is ever published (7.23)');
});

test('7.3: adults-only text on registration', () => {
  assert.equal(ADULT_COURSE_TEXT, 'This course is for adults (18+).');
  assert.match(read('src/app/login/LoginForm.tsx'), /\{?ADULT_COURSE_TEXT\}?/);
});

test('7.8: the delete dialog has the agreed words, accepts any capitals and starts on Cancel', () => {
  const dialog = read('components/b1b2/DeleteDataButton.tsx');
  assert.match(dialog, /Delete all your learning data\?/);
  assert.match(dialog, /This deletes your recordings, your writing, your answers, your review cards and your feedback\./);
  assert.match(dialog, />Type DELETE to confirm</);
  assert.match(dialog, /typed\.trim\(\)\.toUpperCase\(\) === 'DELETE'/);
  assert.match(dialog, /autoFocus\s+disabled=\{busy\}\s+onClick=\{close\}/);
  assert.match(dialog, /\{hasSubscription && <> If you pay/);
  assert.match(dialog, /'Your data has been deleted\.'/);
  assert.doesNotMatch(dialog, /SRS|Stripe|<code|AI feedback logs/);
  // The list in the dialog names each kind of data the deletion covers.
  const tables = read('scripts/lib/test-user.mjs');
  for (const table of ['speaking_attempts', 'writing_submissions', 'week_input_answers', 'vocab_cards', 'learner_errors']) assert.ok(tables.includes(table), table);
});

test('7.5: the syllabus file matches the 20 Dec Syllabus and is B1–B2 only', () => {
  const doc = json('supabase-b1-b2/content/curriculum/two-stage-syllabus.json');
  const week = (n) => doc.weeks[n - 1];
  assert.match(week(9).mainGrammar, /^Future in the past/);
  assert.match(week(20).mainGrammar, /^Causative/);
  assert.match(week(29).mainGrammar, /^Preferences at B2/);
  const all = doc.weeks.map((item) => `${item.mainGrammar} ${item.secondaryGrammar}`).join(' ');
  assert.doesNotMatch(all, /mixed conditional|inversion|cleft|fronting|ellipsis|passive reporting|impersonal|may well/i);
  assert.equal(doc.weeks.some((item) => item.grammar?.stretch), false);
  assert.equal(doc.weeklyTasks.find((task) => task.key === 'grammar').time, '20 min');
  assert.match(doc.weeklyTasks.find((task) => task.key === 'review').time, /15 min a week/);
  assert.match(doc.stages[1].vocabulary, /2–3 extra B2 words/);
  for (const item of doc.externalAssessments) assert.match(item.description, /vocabulary-size test (?:\(about 10 minutes\) )?is coming after the pilot\.$/);
  assert.match(doc.adaptation.ownWords, /tap a word to save it for Review.*up to five words a week.*made with AI.*no audio/);
  assert.doesNotMatch(doc.adaptation.ownWords, /after the pilot/);
  for (const key of ['wordsFromTheTexts', 'everydayTransactions', 'themesAndTheCefr']) assert.ok(doc.adaptation[key], key);
  assert.match(doc.aiAndData.at(-1), /Google.*Groq.*55 days/);
  // Every week's grammar has an authored profile, so the checker is never blind.
  for (let n = 1; n <= 32; n += 1) assert.ok(weekGrammarBrief(n).profiles.length, `week ${n}`);
});

test('7.5: the syllabus page only describes what the app does today', () => {
  const doc = json('supabase-b1-b2/content/curriculum/two-stage-syllabus.json');
  const page = read('src/app/curriculum/page.tsx');
  const shown = JSON.stringify([doc.stages.map((stage) => stage.extraInput), doc.weeklyTasks, doc.progression, doc.placement, doc.nextSteps, doc.principles, doc.adaptation, doc.aiAndData, doc.teachers]);
  // Not built: these come back with the code that does them (list in PR 212).
  assert.doesNotMatch(shown, /grammar clinic|input library|study plan|foundation course|spread over|random sample|pre-filled|timed|saved words|checkpoint|test results|captions|personally find hardest/i);
  // "I think this is right" is a button in the mediation task only.
  const disagree = doc.aiAndData.find((item) => item.includes('I think this is right'));
  assert.match(disagree, /^You can disagree\. In the mediation task, tap/);
  assert.match(read('components/b1b2/MediationTask.tsx'), /'I think this is right'/);
  assert.match(disagree, /"This feedback looks wrong"/);
  assert.match(read('components/b1b2/ReportFeedback.tsx'), />This feedback looks wrong</);
  assert.match(doc.aiAndData.join(' '), new RegExp(`up to ${DAILY_CAP} cards a day`));
  // Every entry left on the page is a whole sentence, and no title is orphaned.
  for (const item of [...Object.values(doc.adaptation), ...doc.aiAndData, ...doc.teachers, ...doc.principles]) assert.match(item, /^[A-Z].*\.$/);
  assert.equal(doc.principles.length, 7, 'the page calls them seven principles');
  assert.doesNotMatch(page, /checkpoints\.map|eight checkpoints|save your own words/i);
});

test('7.23: the privacy page describes the real clean-up, and never points to a missing page', () => {
  const privacy = read('src/app/privacy/page.tsx');
  // cleanup_expired_retention_data() covers Practice and Part 3 recordings only.
  assert.match(privacy, /we delete recordings from Practice and Part 3 discussions after 12 months/);
  assert.match(privacy, /Other recordings from your weekly lessons stay until you delete your learning data/);
  assert.doesNotMatch(privacy, /visit Billing|contact support/);
  assert.doesNotMatch(read('components/b1b2/DeleteDataButton.tsx'), /in Account/);
});

test('7.6 and 7.7: Weeks 9 and 10 role-plays stay drafts and never ask for real details; extra themes', () => {
  const { weeks } = json('supabase-b1-b2/content/curriculum/two-stage-syllabus.json');
  assert.match(weeks[8].conversationScenario.title, /doctor's appointment/);
  assert.match(weeks[9].conversationScenario.title, /delayed train.*refund/);
  for (const week of [weeks[8], weeks[9]]) {
    assert.equal(week.conversationScenario.releaseStage, 'draft');
    assert.match(week.conversationScenario.partnerRule, /never asks for real personal or health details/);
    assert.match(week.cefr.scale, /Goods and services transactions \(B1\)/);
  }
  assert.deepEqual([weeks[3].extraInputThemes, weeks[10].extraInputThemes], [['weather'], ['sport']]);
});

test('7.11 and 7.53: one title and one can-do per week, from the curriculum file', () => {
  const { weeks } = json('supabase-b1-b2/content/curriculum/two-stage-syllabus.json');
  assert.equal(weeks[0].cefr.canDo, 'tell the story of a change in my life, saying how things were before and how they are now');
  for (const detail of details.weeks) {
    assert.equal(detail.title, weeks[detail.number - 1].theme);
    assert.equal(detail.canDo, weeks[detail.number - 1].cefr.canDo);
  }
  for (const page of ['week/[n]', 'dashboard']) assert.match(read(`src/app/${page}/page.tsx`), /week\??\.cefr\.canDo/);
  assert.doesNotMatch(read('src/app/week/[n]/page.tsx'), /details\?\.(?:title|canDo)/);
  // An older database copy of the catalogue can never bring back a second version.
  assert.match(read('lib/curriculum/syllabus.ts'), /if \(bundled\) return \{ \.\.\.bundled, mediation:/);
});

test('7.9: a discussion is one card with its turns inside; talks and practice keep one card each', () => {
  const at = (n) => `2026-12-19T10:0${n}:00.000Z`;
  const turn = (n) => ({ kind: 'part3', weekNumber: 1, source: 'labs', takeKind: null, recordingUrl: `/api/speaking/part3/recording/${n}`, targetKey: `part3:${n}`, transcript: `turn ${n}`, reply: `reply ${n}`, turnIndex: n, feedback: null, createdAt: at(n) });
  const cards = speakingWorkCards([
    turn(3), turn(1), turn(2),
    { kind: 'attempt', weekNumber: 1, source: 'labs', takeKind: null, recordingUrl: '/api/checkpoints/recording/a', targetKey: 'attempt:a', transcript: 'all turns', feedback: { partType: 'discuss_and_decide', summary: 'Good.' }, createdAt: at(4) },
    { kind: 'take', weekNumber: 1, source: 'week', takeKind: 'first', recordingUrl: '/api/week/speaking/take/1', transcript: 'one', feedback: null, createdAt: at(5) },
    { kind: 'take', weekNumber: 1, source: 'week', takeKind: 'retry', recordingUrl: '/api/week/speaking/take/2', transcript: 'two', feedback: null, createdAt: at(6) },
    { kind: 'attempt', weekNumber: null, source: 'labs', takeKind: null, recordingUrl: '', transcript: 'free', feedback: {}, createdAt: at(7) },
  ]);
  assert.deepEqual(cards.map((card) => [card.name, card.tryNumber]), [
    ['Practice · Speaking', null], ['Week 1 · Part 2 · Your talk', 2], ['Week 1 · Part 2 · Your talk', 1], ['Week 1 · Part 3 · Discussion', null],
  ]);
  const discussion = cards.at(-1);
  assert.deepEqual(discussion.turns.map((item) => item.turnIndex), [1, 2, 3]);
  assert.equal(discussion.feedback.summary, 'Good.');
  assert.equal(discussion.targets.length, 4, 'teacher comments on any turn still show');
  assert.equal(firstTalkCard(cards).recordingUrl, '/api/week/speaking/take/1');
});

test('7.9: My work shows the four-part feedback, B1 score words, a play button and British dates', () => {
  const saved = savedSpeakingFeedback({
    tryTwoFixes: [{ before: 'I go', after: 'I went', reason: 'Past.' }],
    wordsToBetter: { text: 'I went.' }, improvedResponse: 'x',
    pronunciation: { hardWords: [{ word: 'town' }] }, targetChecklist: [{ form: 'used to', used: true, quote: 'I used to' }],
  });
  assert.equal(saved.fixes[0].after, 'I went');
  assert.equal(saved.better, 'I went.');
  assert.equal(saved.sounds[0].word, 'town');
  assert.equal(saved.grammar[0].form, 'used to');
  assert.match(oneLineSpeakingFeedback({ tryTwoFixes: [{ before: 'I go', after: 'I went' }] }), /“I go” → “I went”/);
  const page = read('src/app/portfolio/page.tsx');
  for (const words of ['Grammar and words', 'Organising your ideas', 'Talking with others', 'Show the discussion', 'Compare with your first recording', 'How you did (estimate)']) assert.ok(page.includes(words), words);
  assert.doesNotMatch(page, /unmarked|Discourse'|Grammar & vocab|toLocaleString\(\)/);
  assert.match(read('components/b1b2/MyRecording.tsx'), /Play your recording/);
  assert.match(read('components/b1b2/LocalDateTime.tsx'), /'en-GB'/);
});

test('7.9 (e): long spoken sentences are split only between full clauses', () => {
  const options = { maxSentenceWords: 20, fullClausesOnly: true };
  const whole = 'You can always meet the people you know from your old school or from your work when you go to the shop.';
  assert.equal(simplifyToB1B2(whole, options), whole);
  assert.match(simplifyToB1B2('I moved to a new city two years ago because of my job, but I did not know anybody there and it was hard.', options), /job\. But I did not/);
  assert.doesNotMatch(simplifyToB1B2('I like living here in this quiet town near the sea because I can walk to work every day and see my friends.', options), /This is because/);
  assert.equal(britishWords('Movies in an apartment'), 'Films in a flat');
  assert.match(read('lib/b1b2/speaking-evaluation.ts'), /improvedAnswerRetryPrompt\(improvedProblems/);
});

test('7.10: the task times are the syllabus times, everywhere', () => {
  assert.deepEqual(WEEK_TASKS.map((task) => [task.key, task.minutes]), [
    ['grammar', 20], ['vocabulary', 15], ['reading', 15], ['listening', 15], ['speaking', 15], ['writing', 30],
  ]);
  assert.deepEqual(WEEK_PROGRESS_TASKS, WEEK_TASKS.map(({ key, minutes }) => ({ key, minutes })));
  assert.match(read('components/b1b2/WeekTaskCards.tsx'), /Minutes are estimates/);
});

test('7.10, 7.19: three study paces, and the weekly goal text', () => {
  assert.deepEqual(PACE_OPTIONS.map((option) => [option.hours, option.hint]), [[3, 'Light'], [3.5, 'Recommended'], [5, 'Faster']]);
  assert.equal(weeklyGoalText(undefined), 'About 3–3.5 hours a week');
  assert.deepEqual([3, 4, 8, 10].map(studyPaceHours), [3, 3.5, 5, 5]);
  const control = read('components/b1b2/DashboardControls.tsx');
  assert.match(control, /from\('curriculum_preferences'\)\s*\.upsert/);
  assert.doesNotMatch(control, /weekly_goal_hours|Intensive|Sprint/);
});

test('7.15, 7.53, 7.69: one home screen, with clear labels', () => {
  const dashboard = read('src/app/dashboard/page.tsx');
  assert.match(dashboard, /`Continue Week \$\{weekNumber\} · \$\{doneTasks\} of \$\{WEEK_TASKS\.length\} done`/);
  assert.match(dashboard, /Latest speaking/);
  assert.match(dashboard, /oneLineSpeakingFeedback\(latestSpeaking\.feedback\)/);
  assert.match(dashboard, /cards reviewed today/);
  assert.match(read('src/app/page.tsx'), /redirect\('\/dashboard'\)/);
});

test('7.25: a week that is not open says so', () => {
  assert.equal(weekNotOpenText('5'), 'Week 5 opens after the pilot');
  assert.equal(weekNotOpenText('32'), 'Week 32 opens after the pilot');
  assert.equal(weekNotOpenText('99'), 'We cannot find this week');
  assert.match(read('src/app/week/[n]/not-found.tsx'), /href="\/dashboard"/);
});

test('7.27, 7.34: Remember counts what it shows, every item names a rule, and the branches hold in Weeks 1–4', () => {
  for (const week of details.weeks) {
    const items = week.grammar.practice.items;
    assert.ok(items.every((item) => item.reason?.trim()), `Week ${week.number}: every item has a rule line`);
    const of = (title, matches) => ({ title, items: items.filter((item) => matches.test(item.step)) });
    const steps = [of('See it', /^Meaning$/), of('Practise', /^(Choose|Complete|Light)$/), of('Fix it', /^(Fix|Rewrite)$/), of('Use it', /^Use it$/), of('Remember', /^(Extra|Review)\b/)];
    const core = steps[1].items.filter((item) => item.target === 'Main');
    const share = (right) => Object.fromEntries(core.map((item, index) => [item.id, index < right]));
    const [, , fix, , remember] = steps;
    assert.equal(visibleItems(remember, steps, share(core.length)).length, 2);
    assert.equal(visibleItems(remember, steps, share(Math.floor(core.length * 0.5))).length, 5, 'below 60% adds 3 items');
    assert.ok(visibleItems(fix, steps, share(core.length)).every((item) => item.step !== 'Rewrite'), '90%+ skips the rewrites');
    assert.ok(visibleItems(fix, steps, share(Math.floor(core.length * 0.7))).some((item) => item.step === 'Rewrite'));
  }
  assert.match(read('components/b1b2/PracticeItemPager.tsx'), /const total = visible\.length/);
  assert.match(read('components/b1b2/GrammarPractice.tsx'), /<strong>Rule: <\/strong>/);
});

test('7.26, 7.63: word cards are counted one way, show stress, and Listen only with a recording', () => {
  const source = read('lib/curriculum/learner-vocabulary.ts');
  assert.match(source, /words and phrases/);
  const recorded = [...source.matchAll(/'(\/audio\/[^']+\.mp3)'/g)].map((match) => match[1]);
  assert.ok(recorded.length >= 4);
  for (const path of recorded) assert.ok(existsSync(new URL(`../../public${path}`, import.meta.url)), path);
  for (const week of details.weeks) {
    const cards = [...week.vocabulary.core, ...week.vocabulary.collocations, ...week.vocabulary.optional];
    for (const card of cards) {
      const stress = VOCABULARY_STRESS[card.target];
      assert.equal(stress?.toLowerCase(), card.target, card.target);
      assert.match(stress, /[A-Z]{2}/, card.target);
    }
  }
  assert.equal(VOCABULARY_STRESS.challenge, 'CHALlenge');
  assert.equal(VOCABULARY_STRESS.regret, 'reGRET');
});

test('7.64: one "Done for today", "Practise anyway (5 cards)" and tomorrow\'s count', () => {
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.equal(studio.split('Done for today ✓').length - 1, 1);
  assert.match(studio, /Practise anyway \(\$\{PRACTISE_ANYWAY_CARDS\} cards\)/);
  assert.equal(PRACTISE_ANYWAY_CARDS, 5);
  assert.equal(tomorrowLabel(1), 'Tomorrow: 1 card.');
  assert.equal(tomorrowLabel(0), 'Tomorrow: no cards.');
});

test('7.20, 7.65: placement has a start screen, saves progress and gives a plain result', () => {
  const quiz = read('components/b1b2/PlacementQuizClient.tsx');
  assert.match(quiz, /Placement · about 30 minutes · \{questions\.length\} questions and a short piece of writing\./);
  assert.match(quiz, /Please don&apos;t use a dictionary or a translator\./);
  assert.match(quiz, /Your level: \{level\.level\}/);
  assert.deepEqual(Object.values(PLACEMENT_LEVELS).map((entry) => entry.level), ['Below B1', 'B1', 'B1+']);
  for (const { canDo } of Object.values(PLACEMENT_LEVELS)) assert.match(canDo, /^I can .+\.$/);

  const set = placementQuestionSet([{ id: 'P01' }, { id: 'P02' }]);
  const saved = serialisePlacementProgress(set, [2, -1], 'Hello');
  assert.deepEqual(readPlacementProgress(saved, set, 2), { answers: [2, -1], writing: 'Hello' });
  assert.equal(readPlacementProgress(saved, 'P01,P03', 2), null, 'new questions never get old answers');
  for (const bad of [null, '', '{', serialisePlacementProgress(set, []), serialisePlacementProgress(set, [9]), serialisePlacementProgress(set, [1, 1, 1])]) {
    assert.equal(readPlacementProgress(bad, set, 2), null);
  }
  assert.notEqual(placementProgressKey('a'), placementProgressKey('b'), 'learners never share answers');
  assert.ok(LEARNER_STORAGE_PREFIXES.some((prefix) => placementProgressKey('a').startsWith(prefix)), 'deleted with the learner data');

  assert.match(read('src/app/onboarding/page.tsx'), /redirect\('\/onboarding\/placement'\)/);
  assert.match(read('src/app/globals.css'), /html\[data-placement-test\] \[data-hide-during-placement\]/);
  for (const file of ['AppHeader', 'ReportProblemButton']) assert.match(read(`components/b1b2/${file}.tsx`), /data-hide-during-placement/);
});

test('7.58: extra writing tasks use the same word range as the week', () => {
  for (const week of details.weeks) {
    for (const task of writingLabTasksForWeek(week.number)) assert.deepEqual(task.wordRange, week.writing.words, `${week.number} ${task.id}`);
  }
});

test('7.60: verb groups are named by an example, and a hint never shows the answer', () => {
  assert.deepEqual(Object.values(PARTICIPLE_GROUP_LABELS), [
    'cut – cut – cut', 'come – came – come', 'sing – sang – sung', 'buy – bought – bought', 'go – went – gone',
  ]);
  for (const { base, group } of PAST_PARTICIPLES) {
    assert.ok(!participleGroupExample(group, base).startsWith(`${base} –`), base);
  }
  assert.doesNotMatch(read('components/b1b2/ParticipleLabs.tsx'), /A–B|i–a–u/);
});

test('7.61: each text has one attitude question and at most one grammar question', () => {
  for (const skill of ['reading', 'listening']) {
    for (const { week, questions } of details[skill].weeks) {
      assert.equal(questions.filter((question) => question.step === 'Attitude').length, 1, `${skill} ${week}`);
      const language = questions.filter((question) => question.step === 'Language');
      const grammar = language.filter((question) => !/^(Find the word|Complete from)/.test(question.question));
      assert.ok(grammar.length <= 1, `${skill} ${week}`);
    }
  }
});

test('7.66: no price and no upgrade button during the pilot', () => {
  const pricing = read('src/app/pricing/page.tsx');
  assert.match(pricing, /Free during the pilot/);
  assert.match(pricing, /<a href=\{`mailto:\$\{CONTACT_EMAIL\}`\}[^>]*>Schools: contact us<\/a>/);
  assert.doesNotMatch(pricing, /£|€|Upgrade to Pro|checkout|Stripe/);
});

test('7.68: one closed sign-up message, and signed-in learners skip the form', () => {
  const page = read('src/app/login/page.tsx');
  const form = read('src/app/login/LoginForm.tsx');
  assert.match(page, /viewer\.signedIn && params\.mode !== 'update-password'/);
  assert.doesNotMatch(form, /'Sign-up is closed'/);
  assert.match(form, /!\(isSignUp && !signupsOpen\) && \(/);
  assert.match(read('src/app/signup/page.tsx'), /redirect\('\/login\?mode=sign-up'\)/);
});

test('7.70: highlighted words sit in the line, with no gap before punctuation', () => {
  const chip = read('components/b1b2/ListeningSupport.tsx').match(/kind === 'gloss'\s*\? '([^']+)'\s*: '([^']+)'/);
  for (const classes of [chip[1], chip[2]]) assert.doesNotMatch(classes, /min-h|\bp[xy]?-/);
  for (const skill of ['reading', 'listening']) assert.doesNotMatch(JSON.stringify(details[skill].weeks), /\w [?,.!;:](?=[\s"\\])/);
});
