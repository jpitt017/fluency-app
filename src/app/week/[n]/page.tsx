import Link from 'next/link';
import GrammarPractice from '@/components/b1b2/GrammarPractice';
import { participleCheckForWeek } from '@/lib/curriculum/participle-check';
import { loadParticipleHistory } from '@/lib/curriculum/participle-history';
import FocusWeekSection from '@/components/b1b2/FocusWeekSection';
import { ListeningAfterQuestions, ListeningBeforePlayer } from '@/components/b1b2/ListeningSupport';
import { ReadingAfterQuestions, ReadingBeforeQuestions, ReadingPracticeLayout, ReadingText } from '@/components/b1b2/ReadingSupport';
import ListeningTrialPlayer from '@/components/b1b2/ListeningTrialPlayer';
import RememberWeek from '@/components/b1b2/RememberWeek';
import VocabularyPractice from '@/components/b1b2/VocabularyPractice';
import WeekInputTask from '@/components/b1b2/WeekInputTask';
import WeekSpeakingSupport from '@/components/b1b2/WeekSpeakingSupport';
import WritingLab from '@/components/labs/WritingLab';
import WeekTaskLayout, { type WeekTaskEntry } from '@/components/b1b2/WeekTaskLayout';
import TeacherFeedbackCard from '@/components/b1b2/TeacherFeedbackCard';
import WeekSavedSpeaking from '@/components/b1b2/WeekSavedSpeaking';
import { weekSavedSpeakingItems } from '@/lib/curriculum/week-saved-speaking.mjs';
import { getViewer } from '@/lib/b1b2/data';
import { loadDraft, loadWritings, loadRecordings, loadInputReflections } from '@/lib/curriculum/work-storage';
import { restorableWeeklyDrafts } from '@/lib/b1b2/writing-revision.mjs';
import { loadTeacherFeedback } from '@/lib/curriculum/teacher-feedback';
import { recordingTargetKey } from '@/lib/b1b2/teacher-feedback.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { notFound } from 'next/navigation';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { loadPlayableTrialAudio } from '@/lib/curriculum/load-listening-audio';
import { learnerGrammar } from '@/lib/curriculum/learner-grammar';
import { learnerVocabulary } from '@/lib/curriculum/learner-vocabulary';
import { learnerVocabularyExercises } from '@/lib/curriculum/learner-vocabulary-exercises';
import { loadSyllabusContent } from '@/lib/curriculum/syllabus';
import { loadUnlockedModels } from '@/lib/curriculum/week-models';
import { loadWeekPracticeProgress } from '@/lib/curriculum/week-practice-progress';
import { loadSavedInputAnswers } from '@/lib/curriculum/week-input-answers';
import { ensureWeeklyPracticeSummary } from '@/lib/curriculum/week-practice-auto-finish';
import { loadWeekProgress } from '@/lib/curriculum/week-progress';
import { loadWeekSpeakingSupport } from '@/lib/curriculum/week-speaking-support';
import { pronunciationWeek } from '@/lib/curriculum/pronunciation-support.mjs';
import { loadPart3Conversation } from '@/lib/curriculum/part3-conversation';
import { canViewWeek } from '@/lib/curriculum/week-content-status';
import { grammarWritingIdeas, loadWeekSentencePractice } from '@/lib/curriculum/week-sentence-practice';
import {
  plainGrammarTargetsForWeek,
  targetWordsForWeek,
} from '@/lib/curriculum/week-writing-support.mjs';
import { WEEK_TASKS, ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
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

async function loadSavedWork(week: number) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return { writing: [], recordings: [] as Awaited<ReturnType<typeof loadRecordings>>, feedback: [] as Awaited<ReturnType<typeof loadTeacherFeedback>>['items'] };
  const [writings, recordings, comments] = await Promise.all([
    loadWritings(client, user.id, { weekNumber: week, limit: 10 }),
    loadRecordings(client, user.id, { weekNumber: week, limit: 20 }),
    // Teacher feedback for this week, read through the learner's own client:
    // RLS shows only comments about their own work.
    loadTeacherFeedback(client, user.id, { weekNumber: week, limit: 40 }),
  ]);
  return { writing: writings, recordings, feedback: comments.items };
}

/**
 * Teacher comments keyed by the piece of work they are about: a writing's own
 * id, or a recording's `/api/...` playback route, which names exactly the row
 * the comment sits on.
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

export default async function LearnerWeekPage({ params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  if (!/^(?:[1-9]|[12][0-9]|3[0-2])$/.test(n)) notFound();
  const number = Number(n);
  const viewer = await getViewer();
  if (!canViewWeek(viewer.role, number)) notFound();
  // The epoch is read from the database on every load of this page, never
  // taken from a cookie or storage that may predate a deletion elsewhere.
  const [details, syllabus, trialAudio, speakingSupport, sentencePractice, deletionEpoch] = await Promise.all([
    loadLearnerWeek(number),
    loadSyllabusContent(),
    loadPlayableTrialAudio(number),
    loadWeekSpeakingSupport(number),
    loadWeekSentencePractice(number),
    loadPageDeletionEpoch(),
  ]);
  const week = syllabus.weeks.find((item) => item.number === number);
  if (!week) notFound();
  const header = <header><p className="text-sm font-semibold text-indigo-700">Week {number}</p><h1 className="font-serif text-3xl font-semibold">{details?.title ?? week.theme}</h1>
    <p className="mt-4 rounded-xl bg-emerald-50 p-4"><strong>By the end of this week I can… </strong>{details?.canDo ?? week.cefr.canDo}</p></header>;
  if (!details) return <main className="mx-auto max-w-4xl space-y-6 px-4 py-10">
    <DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} />
    <RefreshCurrentWeekOnVisit enabled={viewer.signedIn} />
    <FocusWeekSection week={number} />
    {!viewer.signedIn && <RememberWeek week={number} />}
    {header}
    <section id="week-activities-unavailable" className="scroll-mt-20 rounded-xl border border-stone-200 p-5"><h2 tabIndex={-1} className="font-semibold">Week {number} activities are coming soon</h2><p className="mt-2 text-sm">This week&apos;s tasks aren&apos;t ready yet. You can practise in Practice.</p><Link className="mt-3 inline-block text-indigo-700 underline" href="/labs">Free practice</Link></section>
  </main>;
  if (viewer.user?.id) await ensureWeeklyPracticeSummary(number);
  const [practice, weekProgress, unlockedModels, writingDraft, savedWork, participleHistory, inputAnswers, inputReflections, part3Conversation] = await Promise.all([
    loadWeekPracticeProgress(number),
    loadWeekProgress(viewer.user?.id ?? null, number),
    viewer.signedIn ? loadUnlockedModels(number) : Promise.resolve(null),
    loadSavedDraft(number),
    loadSavedWork(number),
    // The learner's stored participle attempts pick the five check verbs, so
    // a second session does not ask again what they got right in the last one.
    viewer.signedIn ? loadParticipleHistory() : Promise.resolve([]),
    loadSavedInputAnswers(number),
    loadSavedReflections(number),
    loadPart3Conversation(number),
  ]);
  const weekGrammarIdeas = viewer.signedIn ? grammarWritingIdeas(sentencePractice, number) : [];
  // Teacher comments for this week, matched to the work they describe. A
  // comment with nowhere to show yet (the work is not on this page) is still
  // reachable from /portfolio, so it is not dropped from the learner's account.
  const feedbackByTarget = feedbackByWork(savedWork.feedback);
  const writingComments = savedWork.writing.flatMap((item) => feedbackByTarget.get(`writing:${item.id}`) ?? []);
  const recordingComments = savedWork.recordings.flatMap(
    (item) => (recordingTargetKey(item.recordingUrl) ? feedbackByTarget.get(recordingTargetKey(item.recordingUrl) as string) ?? [] : []),
  );
  const grammar = learnerGrammar(number);
  const cards = learnerVocabulary(number);
  const vocabulary = learnerVocabularyExercises(number);
  // The five-item participle check sits once, after the grammar practice it
  // builds on (present/past perfect forms), with this week's verbs first. It
  // is built from the same authored items, so every week with grammar
  // practice gets one — today Weeks 1–4, and any future week the same way.
  const participleItems = grammar ? participleCheckForWeek(number, participleHistory) : null;
  const grammarBody = grammar ? (
    <>
      <GrammarPractice key={`${number}:${viewer.user?.id ?? 'guest'}`} grammar={grammar} week={number} signedIn={viewer.signedIn} userId={viewer.user?.id ?? null} progress={practice.grammar} sentencePractice={sentencePractice} hasVocabulary={Boolean(cards && vocabulary)} participleItems={participleItems} />
    </>
  ) : null;
  const readingText = details.readingSupport.support
    ? <ReadingText support={details.readingSupport.support} />
    : <p className="whitespace-pre-line leading-7">{details.reading.text}</p>;
  const readingReflection = inputReflections.items.find((item) => item.skill === 'reading')?.response ?? '';
  const listeningReflection = inputReflections.items.find((item) => item.skill === 'listening')?.response ?? '';
  const listeningQuestions = <div id="listening-questions"><WeekInputTask key={`${number}:${viewer.user?.id ?? 'guest'}:listening`} week={number} skill="listening" questions={details.listening.questions} available={Boolean(trialAudio || details.listening.audioUrl)} signedIn={viewer.signedIn} initiallyAnswered={inputAnswers.listening} /></div>;
  const listeningAfterQuestions = <ListeningAfterQuestions
    week={number}
    listening={details.listeningSupport}
    signedIn={viewer.signedIn}
    reflectionSupported={inputReflections.supported}
    initialReflection={listeningReflection}
  />;

  // One task is open at a time, walked in the order the finish buttons already
  // use: grammar → vocabulary → reading → listening → speaking → writing. The
  // ✓ marks come from the completion records and the saved attempts the loaders
  // already read; the task order and anchors live in `week-tasks.mjs`.
  const tasks: WeekTaskEntry[] = WEEK_TASKS.flatMap((task) => {
    if (task.key === 'grammar' && grammar) {
      return [{
        ...task,
        heading: 'Grammar practice',
        regionLabel: 'Grammar practice',
        done: weekProgress.grammar.done,

        itemsAnswered: weekProgress.grammar.itemsAnswered,

        progressMinutes: weekProgress.grammar.minutes,
        body: grammarBody,
      }];
    }
    if (task.key === 'vocabulary' && cards && vocabulary) {
      return [{
        ...task,
        heading: `Vocabulary: ${vocabulary.title}`,
        regionLabel: 'Vocabulary practice',
        done: weekProgress.vocabulary.done,

        itemsAnswered: weekProgress.vocabulary.itemsAnswered,

        progressMinutes: weekProgress.vocabulary.minutes,
        body: <VocabularyPractice cards={cards} exercises={vocabulary} signedIn={viewer.signedIn} progress={practice.vocabulary} sentencePractice={sentencePractice} />,
      }];
    }
    if (task.key === 'reading') {
      return [{
        ...task,
        heading: `Reading: ${details.reading.title}`,
        regionLabel: 'Reading practice',
        done: weekProgress.reading.done,

        itemsAnswered: weekProgress.reading.itemsAnswered,

        progressMinutes: weekProgress.reading.minutes,
        body: <ReadingPracticeLayout
          before={<ReadingBeforeQuestions support={details.readingSupport.support} />}
          text={readingText}
          questions={<div id="reading-questions"><WeekInputTask key={`${number}:${viewer.user?.id ?? 'guest'}:reading`} week={number} skill="reading" questions={details.reading.questions} available signedIn={viewer.signedIn} initiallyAnswered={inputAnswers.reading} /></div>}
          after={<ReadingAfterQuestions
            week={number}
            reading={details.readingSupport}
            signedIn={viewer.signedIn}
            reflectionSupported={inputReflections.supported}
            initialReflection={readingReflection}
          />}
        />,
      }];
    }
    if (task.key === 'listening') {
      return [{
        ...task,
        heading: `Listening: ${details.listening.title}`,
        regionLabel: 'Listening practice',
        done: weekProgress.listening.done,

        itemsAnswered: weekProgress.listening.itemsAnswered,

        progressMinutes: weekProgress.listening.minutes,
        body: <>
          <ListeningBeforePlayer support={details.listeningSupport.support} />
          {trialAudio ? <><p className="text-sm text-stone-600">Listen once for the main idea, then once more for the detail.</p><ListeningTrialPlayer trial={trialAudio}>{listeningQuestions}{listeningAfterQuestions}</ListeningTrialPlayer></> : <>{details.listening.audioUrl ? <audio controls src={details.listening.audioUrl} /> : <p>Audio coming soon.</p>}{listeningQuestions}{listeningAfterQuestions}</>}
        </>,
      }];
    }
    if (task.key === 'speaking') {
      return [{
        ...task,
        heading: 'Speaking',
        regionLabel: 'Speaking practice',
        done: weekProgress.speaking.done,

        itemsAnswered: weekProgress.speaking.itemsAnswered,

        progressMinutes: weekProgress.speaking.minutes,
        body: speakingSupport ? <div className="space-y-3"><WeekSpeakingSupport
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
        /><WeekSavedSpeaking items={weekSavedSpeakingItems(savedWork.recordings)} />{recordingComments.length > 0 && <TeacherFeedbackCard items={recordingComments.map((item) => ({ id: item.id, comment: item.comment, teacherName: item.teacherName, age: item.age }))} />}</div> : <div className="space-y-3"><p>{details.speakingPrompt}</p><p><strong>Your notes: </strong>{details.cueCard}</p><Link href={`/labs?week=${number}#speaking`} className={ACTION_BUTTON_CLASS}>Start speaking task</Link></div>,
      }];
    }
    return [{
      ...task,
      heading: 'Writing',
      regionLabel: 'Writing practice',
      done: weekProgress.writing.done,

      itemsAnswered: weekProgress.writing.itemsAnswered,

      progressMinutes: weekProgress.writing.minutes,
      body: <div className="space-y-4">
        <WritingLab
          key={`${number}:${viewer.user?.id ?? 'guest'}`}
          stepped
          initialDraft={writingDraft}
          savedCount={savedWork.writing.length}
          savedDrafts={restorableWeeklyDrafts(savedWork.writing, number, Boolean(unlockedModels?.writing))}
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
          lessonContext={{
            prompt: details.writingPrompt,
            mode: 'free',
            weekNumber: number,
            targetGrammar: plainGrammarTargetsForWeek(number, details.writingGrammar),
            targetVocabulary: targetWordsForWeek(details.writingFeaturedWords, details.writingLinkers),
          }}
        />
        {writingComments.length > 0 && <TeacherFeedbackCard items={writingComments.map((item) => ({ id: item.id, comment: item.comment, teacherName: item.teacherName, age: item.age }))} />}
        {!viewer.signedIn && <Link href={`/labs?week=${number}#writing`} className={ACTION_BUTTON_CLASS}>Start writing task</Link>}
      </div>,
    }];
  });

  return <main className="mx-auto max-w-4xl space-y-6 px-4 py-10">
    <DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} />
    <RefreshCurrentWeekOnVisit enabled={viewer.signedIn} />
    <FocusWeekSection week={number} />
    {!viewer.signedIn && <RememberWeek week={number} />}
    {header}
    <WeekTaskLayout tasks={tasks} />
  </main>;
}
