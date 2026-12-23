# Extra words and practice: migration 0109

File: `supabase-b1-b2/migrations/0109_extra_words.sql` (task 49, session D).
It is additive. No existing table, policy, grant or function signature changes.

## Tables

| Table | What it holds | Who can use it |
|---|---|---|
| `extra_word_settings` | One row: 15 extra words a week, 5 of them saved. The database refuses anything higher. | Signed-in people can read it. Nobody can change it from the app. |
| `learner_extra_words` | Words to know and saved words: the word or phrase, its sentence and place in the text, meaning, Spanish, status and review dates. | A learner can read only their own rows. All writes go through functions. Teachers: no access. |
| `extra_input_log` | Extra listening and reading: 1–180 minutes and a note of up to 200 characters, at most 10 entries a day (Spanish time). | A learner can read, add and delete only their own rows. Teachers: no access. The server role cannot read the note. |
| `review_time_daily` | Seconds and cards reviewed, one row per learner and day. | A learner can read only their own rows. Teachers: no access. |
| `external_test_results` | EF SET and vocabulary-size results. | Server role only. Learners and teachers: no access. |

RLS is on for all five. Signed-out visitors have no access to any of them.

## Policies

| Policy | Rule |
|---|---|
| `extra word settings read` | Any signed-in user can read the limits. |
| `extra words own select` | `auth.uid() = user_id` |
| `extra input own select` / `own insert` / `own delete` | `auth.uid() = user_id` |
| `review time own select` | `auth.uid() = user_id` |

`external_test_results` has no policy, so nobody signed in can reach it.

## Functions

| Function | Who can run it | What it does |
|---|---|---|
| `add_extra_words` | Server role | Adds words the server took from the course text. |
| `claim_extra_word_meaning` | Server role | Lets one request per saved word ask the AI. |
| `set_extra_word_kept`, `remove_saved_word`, `release_waiting_extra_words` | Signed-in learner, own words | Tick or untick, remove, move waiting words in. |
| `apply_extra_word_review`, `record_review_time` | Signed-in learner, own rows | Save a review; add up review time. |
| `teacher_get_extra_practice` | Teachers and admins | Counts and minutes per learner. No words, sentences or notes. |
| `enforce_extra_word_limit` | Trigger | Refuses a 16th extra word, or a 6th saved word, in a week, for every writer. |
| `enforce_extra_input_limit` | Trigger | Refuses an 11th listening or reading entry on one day (Spanish time), for every writer. |
| `extra_word_week`, `extra_word_has_place`, `release_waiting_extra_words_for` | Helpers | The Monday of the week in Spain; the count; the shared release step. |

`delete_my_learning_data()` gains one marked block that clears the four learner
tables. `verify_app_schema()` gains the new names.

## Before applying

Save the live `pg_get_functiondef()` of `delete_my_learning_data()` and
`verify_app_schema()`. The migration stops, and changes nothing, if either one
is not the shape it expects. Apply it only with the **Apply reviewed migration**
workflow.

## How to undo it

1. **Normal way: redeploy the previous app and leave the database alone.** The
   old app never uses these objects, and "Delete my learning data" keeps
   clearing them. No data is lost.
2. **Turn the feature off but keep the app:** a reviewed migration that sets
   `weekly_limit` and `weekly_saved_limit` to 0. New words then wait.
3. **Remove it completely** (deletes learners' words, minutes and notes): only
   with the owner's approval, after the new app is retired, in a new reviewed
   migration. The reviewed SQL for it is `docs/rollouts/extra-words-0109-undo.sql`,
   rehearsed on the local replay database.

A failed apply undoes itself: the workflow runs the file in one transaction.
