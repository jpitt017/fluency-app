import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import WritingLabTaskSelector from '@/components/labs/WritingLabTaskSelector';
import { defaultWritingLabTaskId, writingLabTasksForWeek } from '@/lib/curriculum/writing-lab-tasks.mjs';
import LabPart2TopicSelector from '@/components/labs/LabPart2TopicSelector';
import LabPart3DiscussionSelector from '@/components/labs/LabPart3DiscussionSelector';
import ShadowingLab from '@/components/b1b2/ShadowingLab';
import ParticipleLabs from '@/components/b1b2/ParticipleLabs';
import RefreshCurrentWeekOnVisit from '@/components/b1b2/RefreshCurrentWeekOnVisit';
import { loadDraft, loadWritings } from '@/lib/curriculum/work-storage';
import { restorableWeeklyDrafts } from '@/lib/b1b2/writing-revision.mjs';
import { weeklyWritingDraft } from '@/lib/curriculum/week-done.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { loadUnlockedModels } from '@/lib/curriculum/week-models';
import { loadWeekSpeakingSupport, speakingSupportConfig } from '@/lib/curriculum/week-speaking-support';
import { loadPart3LabState } from '@/lib/curriculum/part3-conversation';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { pronunciationWeek as pronunciationEntry } from '@/lib/curriculum/pronunciation-support.mjs';
import { pronunciationFocusForWeek } from '@/lib/curriculum/pronunciation-support.mjs';
import { discussAndDecidePool } from '@/lib/curriculum/discuss-decide.mjs';
import { buildLabTopics } from '@/lib/curriculum/lab-topics.mjs';
import { canViewWeek } from '@/lib/curriculum/week-content-status';
import { grammarWritingIdeas, loadWeekSentencePractice } from '@/lib/curriculum/week-sentence-practice';
import { loadPracticeWeek } from '@/lib/curriculum/practice-week';
import { talkLength } from '@/lib/b1b2/talk-length.mjs';
import { practiceToolByKey, practiceToolHref } from '@/lib/curriculum/practice-tools.mjs';
import {
  plainGrammarTargetsForWeek,
  targetWordsForWeek,
} from '@/lib/curriculum/week-writing-support.mjs';

import DeletionEpochSync from '@/components/b1b2/DeletionEpochSync';
import { loadPageDeletionEpoch } from '@/lib/b1b2/page-deletion-epoch';

export const dynamic = 'force-dynamic';

/**
 * The learner's saved Practice draft and the writing they have kept here, read
 * through their own client so only their rows are returned. Empty when signed
 * out.
 */
async function loadLabsWork(week: number | null) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return { draft: null, writings: [] };
  const [draft, writings] = await Promise.all([
    loadDraft(client, user.id, { source: week ? 'week' : 'labs', weekNumber: week }),
    loadWritings(client, user.id, { limit: 100 }),
  ]);
  return { draft, writings };
}

type PracticeWeek = Awaited<ReturnType<typeof loadPracticeWeek>>;

/** Published weeks this viewer may open, so no tool shows a draft week. */
function unlockedWeeks(viewer: PracticeWeek['viewer']) {
  return Array.from({ length: 32 }, (_, index) => index + 1).filter((week) => canViewWeek(viewer.role, week));
}

async function writingTool({ viewer, weekNumber, fromWeek }: PracticeWeek) {
  const pronunciationWeek = await loadLearnerWeek(weekNumber);
  // Free practice, unless the learner opened a specific weekly task.
  const selectedWeek = fromWeek ? pronunciationWeek : null;
  const [unlockedModels, labWork, sentencePractice] = await Promise.all([
    selectedWeek ? loadUnlockedModels(weekNumber) : null,
    loadLabsWork(selectedWeek ? weekNumber : null),
    selectedWeek && viewer.signedIn ? loadWeekSentencePractice(weekNumber) : null,
  ]);
  const grammarIdeas = sentencePractice ? grammarWritingIdeas(sentencePractice, weekNumber) : [];
  const weekTargetGrammar = pronunciationWeek
    ? plainGrammarTargetsForWeek(weekNumber, pronunciationWeek.writingGrammar)
    : [];
  const weekTargetWords = pronunciationWeek
    ? targetWordsForWeek(pronunciationWeek.writingFeaturedWords, pronunciationWeek.writingLinkers)
    : [];
  return (
    <WritingLabTaskSelector
      key={`${fromWeek ? weekNumber : 'free'}:${viewer.user?.id ?? 'guest'}`}
      week={weekNumber}
      learnerId={viewer.user?.id ?? null}
      tasks={writingLabTasksForWeek(weekNumber)}
      defaultTaskId={defaultWritingLabTaskId(weekNumber, Boolean(pronunciationWeek))}
      initialLabDraft={selectedWeek ? null : labWork.draft}
      countsForWeek={Boolean(selectedWeek)}
      signedIn={viewer.signedIn}
      weeklyProps={pronunciationWeek ? {
        initialDraft: selectedWeek ? weeklyWritingDraft(labWork.draft, labWork.writings, weekNumber, {
          minWords: selectedWeek.writingWords[0], marked: Boolean(unlockedModels?.writing),
        }) : labWork.draft,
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
        safetyNote: pronunciationWeek.writingSafetyNote,
        revisionQuestions: pronunciationWeek.writingRevisionQuestions,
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
  );
}

async function speakingTool({ viewer, weekNumber, fromWeek }: PracticeWeek) {
  const selectedWeek = fromWeek ? await loadLearnerWeek(weekNumber) : null;
  const unlockedModels = selectedWeek ? await loadUnlockedModels(weekNumber) : null;
  // Dedicated speaking weeks use the saved/capped flow; other published
  // weeks keep the original lab task and its normal completion behaviour.
  const dedicatedSpeaking = Boolean(selectedWeek && speakingSupportConfig(weekNumber));
  // A historic completion alone does not prove a kept first recording exists.
  // Conversely a saved legacy first take already unlocked the weekly model,
  // even if the old completion write failed; preserve that access in the lab.
  const unlockedSpeaking = dedicatedSpeaking && viewer.signedIn ? await loadWeekSpeakingSupport(weekNumber) : null;
  const labTopics = buildLabTopics({ unlockedWeeks: unlockedWeeks(viewer), currentWeek: weekNumber });
  return (
    <>
      {selectedWeek && (dedicatedSpeaking
        ? <p className="text-small font-semibold text-success">To complete the weekly speaking task, <Link href={`/week/${weekNumber}/speaking`} className="underline">record it on the Week {weekNumber} page</Link>. This lab is free practice.</p>
        : <p className="text-small font-semibold text-success">This task counts for Week {weekNumber}.</p>)}
      <LabPart2TopicSelector
        key={`${weekNumber}:${viewer.user?.id ?? 'guest'}`}
        topics={labTopics.pool}
        defaultTopicId={labTopics.defaultTopicId}
        learnerId={viewer.user?.id ?? null}
        unlockedModel={dedicatedSpeaking ? unlockedSpeaking?.model?.text : unlockedModels?.speaking}
      />
    </>
  );
}

async function pronunciationTool({ weekNumber }: PracticeWeek) {
  const pronunciationWeek = await loadLearnerWeek(weekNumber);
  // The same focus as the weekly speaking task, never the four-week phase.
  const pronunciationFocus = pronunciationFocusForWeek(weekNumber)?.focus;
  return (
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
  );
}

async function discussTool({ viewer, weekNumber, fromWeek }: PracticeWeek) {
  // Only published learner-visible weeks for learners; staff may inspect all
  // weeks. This keeps every rotation inside the viewer's existing content
  // entitlement and never promotes draft weeks to learners.
  const unlockedLabWeeks = unlockedWeeks(viewer);
  const [selectedWeek, { conversationsByWeek, turnsUsedByWeek }] = await Promise.all([
    fromWeek ? loadLearnerWeek(weekNumber) : null,
    loadPart3LabState(unlockedLabWeeks),
  ]);
  const labDiscussionKeyLanguageByWeek = selectedWeek
    ? { [weekNumber]: targetWordsForWeek(selectedWeek.writingFeaturedWords, selectedWeek.writingLinkers) }
    : {};
  const labDiscussions = discussAndDecidePool(unlockedLabWeeks, weekNumber);
  const defaultLabDiscussion = labDiscussions.find((set) => set.week === weekNumber) ?? labDiscussions[0] ?? null;
  return (
    <LabPart3DiscussionSelector
      key={`${weekNumber}:${viewer.user?.id ?? 'guest'}`}
      discussions={labDiscussions}
      defaultDiscussionId={defaultLabDiscussion?.id ?? null}
      conversationsByWeek={conversationsByWeek}
      turnsUsedByWeek={turnsUsedByWeek}
      learnerId={viewer.user?.id ?? null}
      keyLanguageByWeek={labDiscussionKeyLanguageByWeek}
    />
  );
}

async function toolBody(key: string, practice: PracticeWeek): Promise<ReactNode> {
  if (key === 'writing') return writingTool(practice);
  if (key === 'speaking') return speakingTool(practice);
  if (key === 'pronunciation') return pronunciationTool(practice);
  if (key === 'verb-forms') return <ParticipleLabs signedIn={practice.viewer.signedIn} week={practice.weekNumber} />;
  return discussTool(practice);
}

type ToolPageProps = {
  params: Promise<{ tool: string }>;
  searchParams: Promise<{ week?: string | string[] }>;
};

export async function generateMetadata({ params }: ToolPageProps): Promise<Metadata> {
  const tool = practiceToolByKey((await params).tool);
  return tool ? { title: `${tool.title} · Practice | Fluency Studio` } : {};
}

/** One Practice tool on its own page: /labs/writing (7.57). */
export default async function PracticeToolPage({ params, searchParams }: ToolPageProps) {
  const tool = practiceToolByKey((await params).tool);
  if (!tool) notFound();
  const practice = await loadPracticeWeek((await searchParams).week);
  const { viewer, weekNumber, fromWeek } = practice;
  const [body, deletionEpoch] = await Promise.all([toolBody(tool.key, practice), loadPageDeletionEpoch()]);

  return (
    <main className="mx-auto max-w-4xl space-y-4 px-3 pb-10 pt-3 sm:px-4 sm:pt-6">
      <DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} />
      <RefreshCurrentWeekOnVisit enabled={viewer.signedIn} currentWeek={fromWeek ? undefined : weekNumber} />
      <p className="flex flex-wrap items-center gap-x-6 text-small font-semibold text-primary">
        <Link href={fromWeek ? `/labs?week=${weekNumber}` : '/labs'} prefetch={false} className="inline-flex min-h-11 items-center">← Practice</Link>
        {/* The way back to a weekly task stays on screen. */}
        {fromWeek && <Link href={`/week/${weekNumber}`} prefetch={false} className="inline-flex min-h-11 items-center">← Back to Week {weekNumber}</Link>}
      </p>
      {!viewer.signedIn && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-primary-line bg-primary-soft p-4 text-small">
          <p>
            <strong>Sign in for feedback.</strong> You can write and record before signing in.
          </p>
          {/* Keep the selected week after sign-in; otherwise the checked task
              becomes free practice and cannot count for the week. */}
          <Link
            href={`/login?next=${encodeURIComponent(practiceToolHref(tool.key, fromWeek ? weekNumber : null))}`}
            className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-primary px-4 py-2 text-small font-semibold text-white hover:bg-primary-strong"
          >
            Sign in for AI feedback →
          </Link>
        </div>
      )}
      <section id={tool.anchor} aria-labelledby="practice-tool-title" className="scroll-mt-20 space-y-4 rounded-card border border-line bg-white p-4 shadow-card sm:p-6">
        <div>
          <h1 id="practice-tool-title" tabIndex={-1} data-route-heading className="font-serif text-heading font-semibold">{tool.title}</h1>
          <p className="mt-1 text-small text-ink-soft">
            {tool.key === 'speaking'
              ? `Speak for ${talkLength(weekNumber).text}. The app writes down what you said and gives you feedback.`
              : tool.text}
          </p>
        </div>
        {body}
      </section>
    </main>
  );
}
