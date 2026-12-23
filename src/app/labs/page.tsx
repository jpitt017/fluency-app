import Link from 'next/link';
import { notFound } from 'next/navigation';
import WritingLabTaskSelector from '@/components/labs/WritingLabTaskSelector';
import { defaultWritingLabTaskId, writingLabTasksForWeek } from '@/lib/curriculum/writing-lab-tasks.mjs';
import LabPart2TopicSelector from '@/components/labs/LabPart2TopicSelector';
import LabPart3DiscussionSelector from '@/components/labs/LabPart3DiscussionSelector';
import ShadowingLab from '@/components/b1b2/ShadowingLab';
import ParticipleLabs from '@/components/b1b2/ParticipleLabs';
import RefreshCurrentWeekOnVisit from '@/components/b1b2/RefreshCurrentWeekOnVisit';
import { getViewer } from '@/lib/b1b2/data';
import { loadDraft, loadWritings, loadRecordings } from '@/lib/curriculum/work-storage';
import { restorableWeeklyDrafts } from '@/lib/b1b2/writing-revision.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { loadUnlockedModels } from '@/lib/curriculum/week-models';
import { loadWeekSpeakingSupport, speakingSupportConfig } from '@/lib/curriculum/week-speaking-support';
import { loadPart3LabState } from '@/lib/curriculum/part3-conversation';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { pronunciationWeek as pronunciationEntry } from '@/lib/curriculum/pronunciation-support.mjs';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { learnerWeekFromParam, phaseForWeek } from '@/lib/curriculum/syllabus';
import { discussAndDecidePool } from '@/lib/curriculum/discuss-decide.mjs';
import { buildLabTopics } from '@/lib/curriculum/lab-topics.mjs';
import { canViewWeek, clampToLearnerVisibleWeek } from '@/lib/curriculum/week-content-status';
import { grammarWritingIdeas, loadWeekSentencePractice } from '@/lib/curriculum/week-sentence-practice';
import {
  plainGrammarTargetsForWeek,
  targetWordsForWeek,
} from '@/lib/curriculum/week-writing-support.mjs';

import DeletionEpochSync from '@/components/b1b2/DeletionEpochSync';
import { loadPageDeletionEpoch } from '@/lib/b1b2/page-deletion-epoch';

export const dynamic = 'force-dynamic';

/**
 * The learner's saved Labs draft and the work they have kept here, read through
 * their own client so only their rows are returned. Empty when signed out.
 */
async function loadLabsWork(week: number | null) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return { draft: null, writings: [], writingCount: 0, recordingCount: 0 };
  const [draft, writings, recordings] = await Promise.all([
    loadDraft(client, user.id, { source: week ? 'week' : 'labs', weekNumber: week }),
    loadWritings(client, user.id, { limit: 100 }),
    loadRecordings(client, user.id, { limit: 100 }),
  ]);
  return {
    draft,
    writings,
    writingCount: writings.length,
    recordingCount: recordings.length,
  };
}

type LabsProps = { searchParams: Promise<{ week?: string | string[] }> };

export default async function LabsPage({ searchParams }: LabsProps) {
  const viewer = await getViewer();
  const weekParam = (await searchParams).week;
  const requestedWeek = weekParam ? learnerWeekFromParam(weekParam) : await currentLearnerWeek();
  if (weekParam && !canViewWeek(viewer.role, requestedWeek)) notFound();
  const weekNumber = canViewWeek(viewer.role, requestedWeek) ? requestedWeek : clampToLearnerVisibleWeek(requestedWeek);
  const unlockedLabWeeks = Array.from({ length: 32 }, (_, index) => index + 1)
    .filter((week) => canViewWeek(viewer.role, week));
  // The current week's pronunciation clips also belong in free practice. Keep
  // writing/speaking free unless the learner opened a specific weekly task.
  const pronunciationWeek = await loadLearnerWeek(weekNumber);
  const selectedWeek = weekParam ? pronunciationWeek : null;
  const unlockedModels = selectedWeek ? await loadUnlockedModels(weekNumber) : null;
  // Dedicated speaking weeks use the saved/capped flow; other published
  // weeks keep the original lab task and its normal completion behaviour.
  const dedicatedSpeaking = Boolean(selectedWeek && speakingSupportConfig(weekNumber));
  // A historic completion alone does not prove a kept first recording exists.
  // Conversely a saved legacy first take already unlocked the weekly model,
  // even if the old completion write failed; preserve that access in the lab.
  const unlockedSpeaking = dedicatedSpeaking && viewer.signedIn ? await loadWeekSpeakingSupport(weekNumber) : null;
  const grammarIdeas = selectedWeek && viewer.signedIn
    ? grammarWritingIdeas(await loadWeekSentencePractice(weekNumber), weekNumber)
    : [];
  // Labs work is saved to the account too, so the number of pieces a learner
  // has kept here is shown and each one is readable in My work.
  const [labWork, part3LabState, deletionEpoch] = await Promise.all([
    loadLabsWork(selectedWeek ? weekNumber : null),
    loadPart3LabState(unlockedLabWeeks),
    loadPageDeletionEpoch(),
  ]);
  const { conversationsByWeek, turnsUsedByWeek } = part3LabState;
  const pronunciationFocus = phaseForWeek(weekNumber)?.pronunciationFocus;
  const weekTargetGrammar = pronunciationWeek
    ? plainGrammarTargetsForWeek(weekNumber, pronunciationWeek.writingGrammar)
    : [];
  const weekTargetWords = pronunciationWeek
    ? targetWordsForWeek(pronunciationWeek.writingFeaturedWords, pronunciationWeek.writingLinkers)
    : [];
  const labDiscussionKeyLanguageByWeek = selectedWeek ? { [weekNumber]: weekTargetWords } : {};
  // Labs only includes published learner-visible weeks for learners; staff may
  // inspect all weeks. This keeps every rotation inside the viewer's existing
  // content entitlement and never promotes draft weeks to learners.
  const labTopics = buildLabTopics({ unlockedWeeks: unlockedLabWeeks, currentWeek: weekNumber });
  const labDiscussions = discussAndDecidePool(unlockedLabWeeks, weekNumber);
  const defaultLabDiscussion = labDiscussions.find((set) => set.week === weekNumber) ?? labDiscussions[0] ?? null;
  // Keep the way back on screen. Weeks with dedicated speaking support use
  // their saved, capped flow; other published weeks still use the lab task.
  const backToWeek = weekParam ? (
    <Link
      href={`/week/${weekNumber}`}
      className="inline-block text-sm font-semibold text-indigo-700 underline"
    >
      ← Back to Week {weekNumber}
    </Link>
  ) : null;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} />
      <RefreshCurrentWeekOnVisit enabled={viewer.signedIn} currentWeek={!weekParam ? weekNumber : undefined} />
      <header className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
              English practice · B1 → B2
            </span>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
              Speaking, writing and role-play practice
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-stone-600">
              Practise speaking and writing. Get feedback to help you improve.
            </p>
            {backToWeek && <p className="mt-2">{backToWeek}</p>}
          </div>
          <Link
            href="/portfolio"
            className="shrink-0 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-100"
          >
            See my work →
          </Link>
        </div>
      </header>

      {!viewer.signedIn && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-5 py-4 text-sm text-indigo-950">
          <p>
            <strong>Sign in for feedback.</strong> You can write and record before signing in.
          </p>
          {/* Keep the selected week after sign-in; otherwise the checked task
              becomes free practice and cannot count for the week. */}
          <Link
            href={`/login?next=${encodeURIComponent(weekParam ? `/labs?week=${weekNumber}` : '/labs')}`}
            className="shrink-0 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
          >
            Sign in for AI feedback →
          </Link>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section id="writing" className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs lg:col-span-6">
          <div className="mb-4 border-b border-stone-100 pb-3">
            {backToWeek}
            <h2 className="text-lg font-bold text-stone-900">Writing practice</h2>
            <p className="text-xs text-stone-500">
              Choose a task and get feedback to help you improve.
            </p>
          </div>
          <WritingLabTaskSelector
            key={`${weekParam ? weekNumber : 'free'}:${viewer.user?.id ?? 'guest'}`}
            week={weekNumber}
            learnerId={viewer.user?.id ?? null}
            tasks={writingLabTasksForWeek(weekNumber)}
            defaultTaskId={defaultWritingLabTaskId(weekNumber, Boolean(pronunciationWeek))}
            initialLabDraft={selectedWeek ? null : labWork.draft}
            countsForWeek={Boolean(selectedWeek)}
            signedIn={viewer.signedIn}
            weeklyProps={pronunciationWeek ? {
              initialDraft: labWork.draft,
              savedDrafts: selectedWeek ? restorableWeeklyDrafts(labWork.writings, weekNumber, Boolean(unlockedModels?.writing)) : [],
              signedIn: viewer.signedIn,
              unlockedModel: unlockedModels?.writing,
              grammarIdeas,
              planFrame: pronunciationWeek.writingPlanFrame,
              requiredPoints: pronunciationWeek.writingRequiredPoints,
              usefulLanguage: pronunciationWeek.writingUsefulLanguage,
              featuredExamples: pronunciationWeek.writingFeaturedExamples,
              linkers: pronunciationWeek.writingLinkers,
              featuredWords: pronunciationWeek.writingFeaturedWords,
              stretchWords: pronunciationWeek.writingStretchWords,
              wordRange: pronunciationWeek.writingWords,
              inputEmail: pronunciationWeek.writingInputEmail,
              callForArticles: pronunciationWeek.writingCallForArticles,
              labGrammarWeek: selectedWeek ? undefined : weekNumber,
              lessonContext: {
                prompt: pronunciationWeek.writingPrompt,
                mode: 'free',
                targetGrammar: weekTargetGrammar,
                targetVocabulary: weekTargetWords,
                ...(selectedWeek ? { weekNumber } : {}),
              },
            } : null}
          />
        </section>

        <section id="speaking" className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs lg:col-span-6">
          <div className="mb-4 border-b border-stone-100 pb-3">
            {backToWeek}
            <h2 className="text-lg font-bold text-stone-900">Speaking practice</h2>
            <p className="text-xs text-stone-500">
              Speak for 60–90 seconds. The app writes down what you said and gives you feedback.
            </p>
            {selectedWeek && (dedicatedSpeaking
              ? <p className="mt-1 text-xs font-semibold text-emerald-800">To complete the weekly speaking task, <Link href={`/week/${weekNumber}#speaking-practice`} className="underline">record it on the Week {weekNumber} page</Link>. This lab is free practice.</p>
              : <p className="mt-1 text-xs font-semibold text-emerald-800">This task counts for Week {weekNumber}.</p>)}
          </div>
          <LabPart2TopicSelector
            key={`${weekNumber}:${viewer.user?.id ?? 'guest'}`}
            topics={labTopics.pool}
            defaultTopicId={labTopics.defaultTopicId}
            learnerId={viewer.user?.id ?? null}
            unlockedModel={dedicatedSpeaking ? unlockedSpeaking?.model?.text : unlockedModels?.speaking}
          />
        </section>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
        <ShadowingLab
          title="Pronunciation practice"
          pronunciationFocus={pronunciationFocus}
          linking={pronunciationEntry(weekNumber)?.linking ?? 'used_to'}
          targets={pronunciationWeek?.shadowingChunks.length ? pronunciationWeek.shadowingChunks.map((chunk, index) => ({
            label: `Week ${weekNumber} · Sentence ${index + 1}`,
            text: chunk.text,
            // Keep the teacher's authored note intact, but use the short-sound
            // wording on learner pages as requested by the B1 review.
            note: chunk.note?.replace(/\bis weak\b/gi, 'has a short sound'),
            audioUrl: chunk.audioUrl,
          })) : [
            {
              label: 'Speed and pauses · Turning point',
              text: 'I had been teaching for six years when I finally booked a one-way ticket.',
              note: 'Listen for the short sound in "for" and stress on "six years" and "one-way ticket".',
            },
            {
              label: 'Joining words · Come round to',
              text: 'My parents came round to the idea after a few months.',
              note: 'Join "came round" smoothly and keep "to the" light.',
            },
            {
              label: 'Groups of consonants · Settle down',
              text: 'They settled down in Valencia after years of travelling.',
              note: 'Practise clear /d/ and /t/ endings without adding an extra vowel.',
            },
          ]}
        />
      </section>

      <section id="verb-forms" className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
        <ParticipleLabs signedIn={viewer.signedIn} week={weekNumber} />
      </section>

      <section aria-label="Part 3 role-play practice" className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
        <LabPart3DiscussionSelector
          key={`${weekNumber}:${viewer.user?.id ?? 'guest'}`}
          discussions={labDiscussions}
          defaultDiscussionId={defaultLabDiscussion?.id ?? null}
          conversationsByWeek={conversationsByWeek}
          turnsUsedByWeek={turnsUsedByWeek}
          learnerId={viewer.user?.id ?? null}
          keyLanguageByWeek={labDiscussionKeyLanguageByWeek}
        />
      </section>
    </main>
  );
}
