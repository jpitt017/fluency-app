# Design tokens for learner screens

This is the look the app already has, written down so every learner screen uses
it in the same way (task 49 · 7.54). The values are in `src/app/globals.css`
under `@theme static`, and Tailwind turns each one into classes: `--color-primary`
gives `bg-primary`, `text-primary` and `border-primary`.

New learner screens use these names, not raw steps such as `indigo-700`. Older
screens move over when they are changed.

## Colours have one role

| Role | Classes | Use it for |
| --- | --- | --- |
| Primary (indigo) | `primary`, `primary-strong`, `primary-soft`, `primary-line` | The one main button, the current step, links, a chosen answer |
| Success (mint/emerald) | `success`, `success-soft`, `success-line` | A right answer, a finished task, the can-do box |
| Error (rose) | `error`, `error-soft`, `error-line` | A wrong answer, something that failed |
| Warning (amber) | `warning`, `warning-soft`, `warning-line` | Nearly right, something to look at |
| Info (light indigo) | `info`, `info-soft`, `info-line` | Examples and explanations |
| Words in a text | `word-new` (amber), `word-known` (green) | New words and known words in reading and listening |
| Text and lines | `ink`, `ink-soft`, `line`, `line-strong` | Main text, small text, card edges, input edges |

Colour is never the only signal: a status also has words, and a mark has ✓ or ✗.

## Type

| Class | Size | Use it for |
| --- | --- | --- |
| `text-title` | 28 px | The page title |
| `text-heading` | 22 px | A task title or a section heading |
| `text-subheading` | 18 px | A heading inside a task |
| `text-body` | 17 px, line height 1.5 | Questions, answers, reading texts |
| `text-small` | 14 px | Times, hints and status lines. Nothing smaller |

## Space and shape

- Spacing is in steps of 8 px: Tailwind `2`, `4`, `6`, `8`. Use `1` or `3` only inside a small control.
- `rounded-card` (16 px) and `shadow-card` for cards; `rounded-control` (12 px) for answers and inputs.
- Every control is at least 44 px high (`min-h-11`).

## Shared pieces

| Piece | File |
| --- | --- |
| Main and second button, disabled look | `lib/curriculum/week-tasks.mjs` (`ACTION_BUTTON_CLASS`, `SECONDARY_ACTION_BUTTON_CLASS`) |
| Task cards on the week page and dashboard | `components/b1b2/WeekTaskCards.tsx` |
| "Step 2 of 6 · Practise" | `components/b1b2/TaskStepper.tsx` |
| Back · step · Next at the bottom | `components/b1b2/TaskBar.tsx` |
| Answer cards | `components/b1b2/OptionCards.tsx` |

## Light only, for now

The app has no dark mode. `color-scheme: only light` stops a browser from
darkening one part of the page by itself.
