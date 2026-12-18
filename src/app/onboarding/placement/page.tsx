import PlacementQuizClient from '@/components/b1b2/PlacementQuizClient';
import { loadPlacementQuestions, loadPlacementTexts } from '@/lib/b1b2/data';
import DeletionEpochSync from '@/components/b1b2/DeletionEpochSync';
import { loadPageDeletionEpoch } from '@/lib/b1b2/page-deletion-epoch';

export const dynamic = 'force-dynamic';

export default async function PlacementQuizPage() {
  const [questions, texts, deletionEpoch] = await Promise.all([loadPlacementQuestions(), loadPlacementTexts(), loadPageDeletionEpoch()]);
  return <><DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} /><PlacementQuizClient questions={questions} texts={texts} /></>;
}
