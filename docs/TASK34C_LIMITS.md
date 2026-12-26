# Daily AI limits and unit costs (task 34c · E2)

The 12 December retest stopped a tester in the middle of a week: an audio check
cost six units and a Part 3 turn three, so the free tier's 30 units ran out after
nine requests. Nothing in the database changed (no migration): the price of one
request is now one unit, and Part 3 is charged once per conversation.

## Daily allowance (unchanged, migration `0035_ai_pilot_limits.sql`)

| Tier | Units per day | Minute limit |
|---|---:|---:|
| free | 30 | 5 per minute |
| pilot | 120 | 12 per minute |
| pro | 180 | 12 per minute |
| staff | 1000 | 60 per minute |

The day rolls over just after midnight, Spain time (`Europe/Madrid`). The 429
message says so, and says roughly how long it is until the reset:

> You've done a lot of practice today! It resets just after midnight, Spain time (in about 6 hours).

## Unit cost per endpoint

Every AI request costs one unit, except Part 3:

| Endpoint | Units |
|---|---:|
| `/api/speaking/evaluate` | 1 |
| `/api/speaking/chat` | 1 |
| `/api/speaking/transcribe` | 1 |
| `/api/week/speaking/check` | 1 |
| `/api/writing/correct` | 1 |
| `/api/review/check-rewrite` | 1 |
| `/api/mediation/feedback` | 1 |
| `/api/week/saved-words` | 1, when the AI writes a meaning |
| `/api/week/sentence` | 1, when the AI checks the sentence |
| `/api/speaking/part3/turn` | 4, on the first turn of a conversation only |

Later turns of the same Part 3 conversation are authorised with `units: 0`: the
caller is still signed in and the twelve-turn weekly cap still applies, but
nothing more is charged. The constants live in `lib/b1b2/ai-usage-costs.mjs`.

## Does one week fit?

One full week in one sitting, at the pace the course asks for:

| Part | Units |
|---|---:|
| Part 1 · 3 questions, one retry each | 6 |
| Part 2 · try and retry | 2 |
| Part 3 · one conversation (12 turns) + report | 5 |
| Part 4 · try and retry | 2 |
| Writing · 2 drafts | 2 |
| Labs · 2 use-it sentences + 1 speaking check | 3 |
| **Total** | **20** |

20 of the free tier's 30 units leaves 33% in hand. Even the worst case — every
retry on every part — is 27 units, still inside the free allowance.

## Tester and owner exemption (no migration)

Set `AI_LIMIT_EXEMPT_USER_IDS` to a comma- or space-separated list of user ids
(UUIDs). An exempt user is never stopped by the daily cap: the guard reports the
`staff` tier, sends `X-AI-Units-Charged: 0` and `X-AI-Usage-Exempt: true`, and
charges nothing. Ordinary learners keep their limit. The value is read from the
server environment, so no database change is needed.
