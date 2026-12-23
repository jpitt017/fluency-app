import 'server-only';
import { learnerGrammar } from './learner-grammar';
import { learnerVocabulary } from './learner-vocabulary';
import { learnerVocabularyExercises } from './learner-vocabulary-exercises';
import { WEEK_TASKS } from './week-tasks.mjs';

/** The tasks a week has, in order. A week without grammar or words skips that card. */
export function weekTasksFor(week: number) {
  return WEEK_TASKS.filter((task) => {
    if (task.key === 'grammar') return Boolean(learnerGrammar(week));
    if (task.key === 'vocabulary') return Boolean(learnerVocabulary(week) && learnerVocabularyExercises(week));
    return true;
  });
}
