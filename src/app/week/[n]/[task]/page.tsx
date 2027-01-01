import Link from 'next/link';
import GrammarPractice from '@/components/b1b2/GrammarPractice';
import { ListeningAfterQuestions, ListeningBeforePlayer } from '@/components/b1b2/ListeningSupport';
import { ReadingAfterQuestions, ReadingBeforeQuestions, ReadingText } from '@/components/b1b2/ReadingSupport';
import RememberWeek from '@/components/b1b2/RememberWeek';
import VocabularyPractice from '@/components/b1b2/VocabularyPractice';
import { SaveWordsProvider } from '@/components/b1b2/SaveWords';
import WeekInputTask from '@/components/b1b2/WeekInputTask';
import WeekSpeakingSupport from '@/components/b1b2/WeekSpeakingSupport';
import WritingLab from '@/components/labs/WritingLab';
import ReportProblemButton from '@/components/b1b2/ReportProblemButton';
import TeacherFeedbackCard from '@/components/b1b2/TeacherFeedbackCard';
import WeekSavedSpeaking from '@/components/b1b2/WeekSavedSpeaking';
import { weekSavedSpeakingItems } from '@/lib/curriculum/week-saved-speaking.mjs';
import { getViewer } from '@/lib/b1b2/data';
import { loadDraft, loadWritings, loadRecordings, loadInputReflections } from '@/lib/curriculum/work-storage';
import { restorableWeeklyDrafts, skippedWeeklyDraft } from '@/lib/b1b2/writing-revision.mjs';
import { weeklyWritingDraft } from '@/lib/curriculum/week-done.mjs';
import { loadTeacherFeedback } from '@/lib/curriculum/teacher-feedback';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { courseText } from '@/lib/curriculum/course-text';
import { loadSavedWords } from '@/lib/curriculum/saved-words.mjs';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound, redirect } from 'next/navigation';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { loadListeningClips } from '@/lib/curriculum/load-listening-clips';
import { loadPlayableTrialAudio } from '@/lib/curriculum/load-listening-audio';
import { learnerGrammar } from '@/lib/curriculum/learner-grammar';
import { learnerVocabulary, vocabularyCountText } from '@/lib/curriculum/learner-vocabulary';
import { learnerVocabularyExercises } from '@/lib/curriculum/learner-vocabulary-exercises';
import { loadSyllabusContent } from '@/lib/curriculum/syllabus';
import { loadUnlockedModels } from '@/lib/curriculum/week-models';
import { loadWeekPracticeProgress } from '@/lib/curriculum/week-practice-progress';
import { loadSavedInputAnswers } from '@/lib/curriculum/week-input-answers';
import { ensureWeeklyPracticeSummary } from '@/lib/curriculum/week-practice-auto-finish';
import { loadWeekSpeakingSupport } from '@/lib/curriculum/week-speaking-support';
import { pronunciationWeek } from '@/lib/curriculum/pronunciation-support.mjs';
import { loadPart3Conversation } from '@/lib/curriculum/part3-conversation';
import { canViewWeek } from '@/lib/curriculum/week-content-status';
import { grammarWritingIdeas, loadWeekSentencePractice } from '@/lib/curriculum/week-sentence-practice';
import {
  plainGrammarTargetsForWeek,
  targetWordsForWeek,
} from '@/lib/curriculum/week-writing-support.mjs';
import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS, nextWeekTask, weekTaskByKey, weekTaskMinutesText } from '@/lib/curriculum/week-tasks.mjs';
import { weekTasksFor } from '@/lib/curriculum/week-task-list';
import RefreshCurrentWeekOnVisit from '@/components/b1b2/RefreshCurrentWeekOnVisit';
import DeletionEpochSync from '@/components/b1b2/DeletionEpochSync';
import { loadPageDeletionEpoch } from '@/lib/b1b2/page-deletion-epoch';

export const dynamic = 'force-dynamic';

/**
 * The learner's own saved draft and work for this week, read through their
 * authenticated client so RLS decides what they may see. Both are empty for a
 * signed-out visitor and on a schema without 0090.
 */
async function loadSavedDraft(week: number) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return null;
  return loadDraft(client, user.id, { source: 'week', weekNumber: week });
}

async function loadSavedReflections(week: number) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return { items: [], supported: false } as const;
  return loadInputReflections(client, user.id, { weekNumber: week, limit: 2 });
}

/** This text's saved words; `supported` is false until 0109 is live. */
async function loadSavedWordsState(week: number, skill: 'reading' | 'listening', finished: boolean) {
  const client = await createServerSupabase();
  if (!client) return { supported: false, count: 0, words: [], onTheWay: [] };
  const userId = (await client.auth.getUser()).data.user?.id ?? null;
  return loadSavedWords({ client, admin: createAdminSupabase(), userId, week, skill, finished, source: courseText(week, skill) });
}

async function loadSavedWork(week: number) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return { writing: [], recordings: [] as Awaited<ReturnType<typeof loadRecordings>>, feedback: [] as Awaited<ReturnType<typeof loadTeacherFeedback>>['items'] };
  const [writings, recordings, comments] = await Promise.all([
    loadWritings(client, user.id, { weekNumber: week, limit: 10 }),
    // As many as My work: a full Part 3 (12 turns) must not push out an older answer.
    loadRecordings(client, user.id, { weekNumber: week, limit: 100 }),
    // Teacher feedback for this week, read through the learner's own client:
    // RLS shows only comments about their own work.
    loadTeacherFeedback(client, user.id, { weekNumber: week, limit: 40 }),
  ]);
  return { writing: writings, recordings, feedback: comments.items };
}

/**
 * Teacher comments keyed by the row they are on: a writing or a recording. The
 * recording's audio does not have to exist any more.
 */
function feedbackByWork(feedback: Awaited<ReturnType<typeof loadTeacherFeedback>>['items']) {
  const map = new Map<string, typeof feedback>();
  for (const item of feedback) {
    const list = map.get(item.targetKey) ?? [];
    list.push(item);
    map.set(item.targetKey, list);
  }
  return map;
}

type NextTask = { href: string; label: string };
type TaskView = { heading: string; regionLabel: string; body: ReactNode };
type WeekDetails = NonNullable<Awaited<ReturnType<typeof loadLearnerWeek>>>;
type Viewer = Awaited<ReturnType<typeof getViewer>>;

async function grammarTask(number: number, viewer: Viewer, hasVocabulary: boolean): Promise<TaskView | null> {
  const grammar = learnerGrammar(number);
  if (!grammar) return null;
  const [practice, sentencePractice] = await Promise.all([
    loadWeekPracticeProgress(number),
    loadWeekSentencePractice(number),
  ]);
  return {
    heading: 'Grammar practice',
    regionLabel: 'Grammar practice',
    body: <GrammarPractice key={`${number}:${viewer.user?.id ?? 'guest'}`} grammar={grammar} week={number} signedIn={viewer.signedIn} userId={viewer.user?.id ?? null} progress={practice.grammar} sentencePractice={sentencePractice} hasVocabulary={hasVocabulary} />,
  };
}

async function vocabularyTask(number: number, viewer: Viewer): Promise<TaskView | null> {
  const cards = learnerVocabulary(number);
  const vocabulary = learnerVocabularyExercises(number);
  if (!cards || !vocabulary) return null;
  const [practice, sentencePractice] = await Promise.all([loadWeekPracticeProgress(number), loadWeekSentencePractice(number)]);
  return {
    heading: `Vocabulary: ${vocabulary.title}`,
    regionLabel: 'Vocabulary practice',
    body: <VocabularyPractice cards={cards} countText={vocabularyCountText(number)} exercises={vocabulary} signedIn={viewer.signedIn} progress={practice.vocabulary} sentencePractice={sentencePractice} />,
  };
}

async function readingTask(number: number, viewer: Viewer, details: WeekDetails, next: NextTask): Promise<TaskView> {
  const [inputAnswers, inputReflections, savedWords] = await Promise.all([loadSavedInputAnswers(number), loadSavedReflections(number), loadSavedWordsState(number, 'reading', details.readingSupport.questionsAnswered)]);
  const readingText = details.readingSupport.support
    ? <ReadingText support={details.readingSupport.support} />
    : <p className="whitespace-pre-line text-body">{details.reading.text}</p>;
  const readingReflection = inputReflections.items.find((item) => item.skill === 'reading')?.response ?? '';
  return {
    heading: `Reading: ${details.reading.title}`,
    regionLabel: 'Reading practice',
    body: <SaveWordsProvider key={`${number}:${viewer.user?.id ?? 'guest'}:reading`} week={number} skill="reading" signedIn={viewer.signedIn} finished={details.readingSupport.questionsAnswered} initial={savedWords}><WeekInputTask
      week={number}
      skill="reading"
      questions={details.reading.questions}
      available
      signedIn={viewer.signedIn}
      initiallyAnswered={inputAnswers.reading}
      before={<ReadingBeforeQuestions support={details.readingSupport.support} />}
      text={readingText}
      next={next}
      hasReviewWords={Boolean(details.readingSupport.support?.wordsToKnow.length)}
      after={<ReadingAfterQuestions
        week={number}
        reading={details.readingSupport}
        signedIn={viewer.signedIn}
        reflectionSupported={inputReflections.supported}
        initialReflection={readingReflection}
      />}
    /></SaveWordsProvider>,
  };
}

async function listeningTask(number: number, viewer: Viewer, details: WeekDetails, next: NextTask): Promise<TaskView> {
  const [trialAudio, inputAnswers, inputReflections, savedWords] = await Promise.all([
    loadPlayableTrialAudio(number), loadSavedInputAnswers(number), loadSavedReflections(number), loadSavedWordsState(number, 'listening', details.listeningSupport.transcriptUnlocked),
  ]);
  const clips = await loadListeningClips(trialAudio, details.listening.questions.map((question) => question.id));
  const listeningReflection = inputReflections.items.find((item) => item.skill === 'listening')?.response ?? '';
  const listeningAfterQuestions = <ListeningAfterQuestions
    week={number}
    listening={details.listeningSupport}
    signedIn={viewer.signedIn}
    reflectionSupported={inputReflections.supported}
    initialReflection={listeningReflection}
  />;

  return {
    heading: `Listening: ${details.listening.title}`,
    regionLabel: 'Listening practice',
    body: <SaveWordsProvider key={`${number}:${viewer.user?.id ?? 'guest'}:listening`} week={number} skill="listening" signedIn={viewer.signedIn} finished={details.listeningSupport.transcriptUnlocked} initial={savedWords}><WeekInputTask
      week={number}
      skill="listening"
      questions={details.listening.questions}
      available={Boolean(trialAudio || details.listening.audioUrl)}
      signedIn={viewer.signedIn}
      initiallyAnswered={inputAnswers.listening}
      before={<ListeningBeforePlayer support={details.listeningSupport.support} />}
      // The captions hold the answers to the gaps, so their address stays here.
      trial={trialAudio && { ...trialAudio, captionsUrl: null }}
      clips={clips}
      audioUrl={details.listening.audioUrl}
      next={next}
      hasReviewWords={Boolean(details.listeningSupport.support?.wordsToKnow.length)}
      after={listeningAfterQuestions}
    /></SaveWordsProvider>,
  };
}

async function speakingTask(number: number, viewer: Viewer, details: WeekDetails, next: NextTask): Promise<TaskView> {
  const [speakingSupport, savedWork, part3Conversation] = await Promise.all([
    loadWeekSpeakingSupport(number), loadSavedWork(number), loadPart3Conversation(number),
  ]);
  // Teacher comments for this week, matched to the recording they describe. A
  // comment with nowhere to show here is still reachable from /portfolio.
  const feedbackByTarget = feedbackByWork(savedWork.feedback);
  const recordingComments = savedWork.recordings.flatMap(
    (item) => (item.targetKey ? feedbackByTarget.get(item.targetKey) ?? [] : []),
  );
  const footer = <><WeekSavedSpeaking items={weekSavedSpeakingItems(savedWork.recordings)} />{recordingComments.length > 0 && <TeacherFeedbackCard items={recordingComments.map((item) => ({ id: item.id, comment: item.comment, teacherName: item.teacherName, age: item.age }))} />}</>;
  return {
    heading: 'Speaking',
    regionLabel: 'Speaking practice',
    body: speakingSupport ? <WeekSpeakingSupport
          week={number} prompt={details.speakingPrompt} cueCard={details.cueCard} signedIn={viewer.signedIn}
          planNotes={speakingSupport.planNotes} usefulPhrases={speakingSupport.usefulPhrases}
          initialNotes={speakingSupport.notes} available={speakingSupport.available} weekRecorded={speakingSupport.weekRecorded}
          first={speakingSupport.first} tries={speakingSupport.tries} firstVersions={speakingSupport.firstVersions}
          retryCount={speakingSupport.retryCount} checksUsed={speakingSupport.checksUsed} pending={speakingSupport.pending}
          recordings={speakingSupport.recordings} model={speakingSupport.model} speakingParts={details.speakingParts}
          part3Conversation={part3Conversation}
          weekPronunciationFocus={
            (() => {
              const pronunciation = pronunciationWeek(number);
              return pronunciation
                ? {
                    focus: pronunciation.focus,
                    tip: pronunciation.tip,
                    model: pronunciation.model,
                    modelStress: pronunciation.modelStress,
                    modelAudioUrl: pronunciation.modelAudioUrl,
                  }
                : null;
            })()
          }
          next={next}
          footer={footer}
        /> : <div className="space-y-3"><p>{details.speakingPrompt}</p><p><strong>Your notes: </strong>{details.cueCard}</p><Link href={`/labs/speaking?week=${number}`} className={ACTION_BUTTON_CLASS}>Start speaking task</Link>{footer}</div>,
  };
}

async function writingTask(number: number, viewer: Viewer, details: WeekDetails, next: NextTask): Promise<TaskView> {
  const [sentencePractice, unlockedModels, writingDraft, savedWork] = await Promise.all([
    loadWeekSentencePractice(number),
    viewer.signedIn ? loadUnlockedModels(number) : Promise.resolve(null),
    loadSavedDraft(number),
    loadSavedWork(number),
  ]);
  const weekGrammarIdeas = viewer.signedIn ? grammarWritingIdeas(sentencePractice, number) : [];
  const feedbackByTarget = feedbackByWork(savedWork.feedback);
  const writingComments = savedWork.writing.flatMap((item) => feedbackByTarget.get(`writing:${item.id}`) ?? []);
  const skippedDraft = skippedWeeklyDraft(savedWork.writing, number);
  const writingFooter = <>
    {writingComments.length > 0 && <TeacherFeedbackCard items={writingComments.map((item) => ({ id: item.id, comment: item.comment, teacherName: item.teacherName, age: item.age }))} />}
        {!viewer.signedIn && <Link href={`/labs/writing?week=${number}`} className={ACTION_BUTTON_CLASS}>Start writing task</Link>}
  </>;
  return {
    heading: 'Writing',
    regionLabel: 'Writing practice',
    body: <WritingLab
          key={`${number}:${viewer.user?.id ?? 'guest'}`}
          weekTask={{ next, footer: writingFooter }}
          initialDraft={weeklyWritingDraft(writingDraft, savedWork.writing, number, {
            minWords: details.writingWords[0], marked: Boolean(unlockedModels?.writing),
          })}
          savedCount={savedWork.writing.length}
          savedDrafts={skippedDraft ? [skippedDraft] : restorableWeeklyDrafts(savedWork.writing, number, Boolean(unlockedModels?.writing))}
          signedIn={viewer.signedIn}
          unlockedModel={unlockedModels?.writing ?? null}
          grammarIdeas={weekGrammarIdeas}
          planFrame={details.writingPlanFrame}
          requiredPoints={details.writingRequiredPoints}
          usefulLanguage={details.writingUsefulLanguage}
          featuredExamples={details.writingFeaturedExamples}
          linkers={details.writingLinkers}
          featuredWords={details.writingFeaturedWords}
          stretchWords={details.writingStretchWords}
          wordRange={details.writingWords}
          inputEmail={details.writingInputEmail}
          callForArticles={details.writingCallForArticles}
          safetyNote={details.writingSafetyNote}
          revisionQuestions={details.writingRevisionQuestions}
          lessonContext={{
            prompt: details.writingPrompt,
            mode: 'free',
            weekNumber: number,
            targetGrammar: plainGrammarTargetsForWeek(number, details.writingGrammar),
            targetVocabulary: targetWordsForWeek(details.writingFeaturedWords, details.writingLinkers),
          }}
        />,
  };
}

type TaskPageProps = { params: Promise<{ n: string; task: string }> };

export async function generateMetadata({ params }: TaskPageProps): Promise<Metadata> {
  const { n, task } = await params;
  const entry = weekTaskByKey(task);
  return entry ? { title: `${entry.label} · Week ${n} | Fluency Studio` } : {};
}

/** One week task on its own page: /week/1/grammar (7.46). */
export default async function LearnerWeekTaskPage({ params }: TaskPageProps) {
  const { n, task: taskKey } = await params;
  if (!/^(?:[1-9]|[12][0-9]|3[0-2])$/.test(n)) notFound();
  const number = Number(n);
  const viewer = await getViewer();
  if (!canViewWeek(viewer.role, number)) notFound();
  const task = weekTaskByKey(taskKey);
  if (!task) notFound();
  // The epoch is read from the database on every load of this page, never
  // taken from a cookie or storage that may predate a deletion elsewhere.
  const [details, syllabus, deletionEpoch] = await Promise.all([
    loadLearnerWeek(number), loadSyllabusContent(), loadPageDeletionEpoch(),
  ]);
  const week = syllabus.weeks.find((item) => item.number === number);
  if (!week) notFound();
  const tasks = details ? weekTasksFor(number) : [];
  // The week page explains what is missing, so send the learner there.
  if (!details || !tasks.some((entry) => entry.key === task.key)) redirect(`/week/${number}`);
  if (viewer.user?.id) await ensureWeeklyPracticeSummary(number);
  const next = nextWeekTask(tasks, task.key, number);
  const view = task.key === 'grammar' ? await grammarTask(number, viewer, tasks.some((entry) => entry.key === 'vocabulary'))
    : task.key === 'vocabulary' ? await vocabularyTask(number, viewer)
    : task.key === 'reading' ? await readingTask(number, viewer, details, next)
    : task.key === 'listening' ? await listeningTask(number, viewer, details, next)
    : task.key === 'speaking' ? await speakingTask(number, viewer, details, next)
    : await writingTask(number, viewer, details, next);
  if (!view) redirect(`/week/${number}`);

  return <main data-task-page={task.key} className="mx-auto max-w-4xl px-3 pb-10 pt-3 sm:px-4 sm:pt-6">
    <DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} />
    <RefreshCurrentWeekOnVisit enabled={viewer.signedIn} />
    {!viewer.signedIn && <RememberWeek week={number} />}
    <p className="flex items-center justify-between gap-3 text-small text-ink-soft">
      <Link href={`/week/${number}`} prefetch={false} className="flex min-h-11 min-w-0 items-center font-semibold text-primary"><span className="truncate">← Week {number}: {week.theme}</span></Link>
      <span className="shrink-0">{weekTaskMinutesText(task.minutes)}</span>
    </p>
    {/* The scroll margin is the sticky header and the week link above: opening a step shows both in full. */}
    <section
      id={task.anchor}
      aria-label={view.regionLabel}
      className="flex min-h-[calc(100dvh-8.5rem)] scroll-mt-29 flex-col rounded-card border border-line bg-white p-4 shadow-card sm:min-h-0 sm:p-6"
    >
      <h1 tabIndex={-1} data-route-heading className="text-heading font-semibold">{view.heading}</h1>
      <div id={`${task.anchor}-body`} className="mt-3 flex flex-1 flex-col gap-4">{view.body}</div>
    </section>
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
      <Link href={next.href} prefetch={false} className={SECONDARY_ACTION_BUTTON_CLASS}>{next.label}</Link>
      <ReportProblemButton className="inline-flex min-h-11 items-center text-small font-semibold text-ink-soft underline" />
    </div>
  </main>;
}
