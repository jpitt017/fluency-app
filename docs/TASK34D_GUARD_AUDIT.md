# Task 34d guard audit

This is the A2 inventory of the guard rules introduced by PR #180. The fixture
column records the case that caused the rule to be added. “General condition” is
what the code now checks; it is deliberately narrower than a style rule and does
not decide that an ungrammatical form is correct.

| Fixture case | Old rule | General condition now used |
| --- | --- | --- |
| F8 `relax for tomorrow` | Exact phrase | Keep `for` after a preparation/rest verb when it introduces a purpose or event. |
| F7 `partway → partly` | Exact word pair | Keep the valid word `partway`; a different adverb is not a spelling fix. |
| T1 `finish at 11 → finish by 11` | Three hard-coded hour words | Do not turn an exact time after finish/end/stop/close/arrive/leave into a deadline; numeric and word clock times are covered. |
| T2 `cause it does → because they do` | Exact clause | Do not change singular `it` to plural `they` while expanding a causal clause. |
| F1 `start training → train` | Fixture verb | Preserve aspectual start/begin, stop/finish and continue families. |
| F1 `start training → start to train` | Fixture verb | `-ing` and `to` complements after start/begin/continue are both acceptable. |
| F4/T3 `more better → much better` | Two irregular adjectives | Remove the double comparative without adding intensity (`more better/worse → better/worse`). |
| F7 `Graffier neighbourhood → Graffiti neighbourhood` | Fixture name | Preserve a capitalised learner place name in a place-name context. |
| T1 `has → may have` | Fixture modal | Do not introduce uncertainty when the learner made a definite `has` claim. |
| F10 `was cook → was a cook` | Exact verb and following `for` | A bare action verb after `was/were` needs a verb-form repair, not an article; common action verbs and several complements are covered. |
| T1/F2 `job → house/chore/duty` | Fixture noun | Preserve a grammatical `job` noun unless only its inflection changes. |
| F8 `day → last minute`; other eval `late → delayed` | Exact pairs | Preserve the learner's time meaning. |
| F7 `areas → area` | Fixture sentence | Keep plural agreement after `one of the` and before a plural auxiliary. |
| F13 `in spring → in the spring` | Fixture season | Bare and definite-article season expressions are both acceptable. |
| F1 `practise five hours → practise for five hours` | Fixture activity | A bare duration after a duration-taking activity is acceptable. |
| F8 `book a table before → in advance` | Fixture phrase | A sentence-final `before` is an optional naturalness alternative, not Better. |
| T2 `prevent anyone getting injured → prevent … from` | Fixture phrase | Both British verb patterns are acceptable. |
| F4 `on a weekend → on weekends` | Fixture phrase | Singular and plural generic weekend expressions are both acceptable. |
| F8 `the stress → stress` | Fixture phrase | Definite and zero article preserve this acceptable meaning. |
| F8 `on the weekend → at the weekend` | Fixture phrase | American and British prepositions are both acceptable; British wording is a tip. |
| F8 `like → such as`; F1 `take a rest → rest` | Fixture phrases | Optional equivalent phrasing is not a correction. |
| F1/F8 optional tense and word choices | Fixture-specific tip set | Correct alternative tense/plan wording remains a tip, not Better. |
| F7/F8 British word/spelling choices | Fixture set (`movie`, `neighborhood`, `practice`, etc.) | American English and valid synonyms remain correct; the British alternative is a tip. |
| F9 `at 20 years old → when she was 20` | Exact age 20 plus split spans | Protect correct `at + number/number-word + year(s) old`, including split edit spans and other ages. |
| F7 `started → was started` | Incorrect exact-sentence exception | **Removed.** An active form with `by + agent` is ungrammatical here, so the expected passive is allowed. |
| F12 correct passive/comparative; F10 correct `would`; F11 correct perfect | Structure examples | Preserve an actually correct passive, comparison, past habit or perfect structure, while broken forms do not match. |

`tests/unit/task34d-guards.test.mjs` adds non-fixture protected and repair cases
for the rules that were sentence-fitted (purpose, clock time, causal pronoun,
bare action verb, age and F7 passive). Existing guard tests supply the paired
non-fixture cases for the already-general families above.
