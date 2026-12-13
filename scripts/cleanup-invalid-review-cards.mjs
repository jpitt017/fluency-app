#!/usr/bin/env node
/**
 * One-off clean-up: a Review card may exist only if its correction still
 * passes the validators and guards the app runs *today* (task 37 · F4).
 *
 * Modes
 *   report      (default) SELECT only: count the cards that would now be
 *               rejected, per user and per reason, and write a manifest of
 *               card IDs. Never writes. This is the dry run.
 *   delete      re-scan, then remove exactly the cards that fail today, each
 *               guarded by its id and observed updated-at. Requires --confirm.
 *   reclassify  move `other` cards to a plain category when the rules say so
 *               (task 37 · F3). Requires --confirm.
 *
 * Logs contain counts, reasons, hashed user keys and card IDs only — never a
 * learner's words, explanations or answers.
 *
 * Scope of `report`/`delete`: non-suspended, not-mastered, `fix_sentence`
 * cards that carry a `learner_error_id` (i.e. cards born from an AI
 * correction). Authored answer-key cards (cloze/choice, week practice,
 * sentence tasks) are counted separately but never removed here: their
 * "correction" is the authored key, not an AI proposal.
 *
 * What "current validators" means, in the order the app applies them:
 *   1. false-correction-guard: meaning/optional-choice/week-structure guards
 *      (speaking stack, task 34c);
 *   2. ai-review-card-filter: single-point diff, meaning preserved, specific
 *      B1 rule in the explanation (writing + speaking card gate).
 * The LLM edit verifier (edit-verifier.mjs) cannot be replayed offline — its
 * per-edit verdicts are not stored — so its past decisions are not rechecked
 * here. That gap is reported, never silently ignored.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { evaluateAiCorrectionForCard } from '../lib/b1b2/ai-review-card-filter.mjs';
import {
  correctWeekStructureReason,
  falseCorrectionReason,
  taskTipOnlyReason,
} from '../lib/b1b2/false-correction-guard.mjs';

const EXPECTED_PROJECT_REF = 'ebzmkhrssgnzmixfsuso';
const DELETE_CONFIRMATION = 'remove invalid review cards';
const RECLASSIFY_CONFIRMATION = 'reclassify other review cards';
const MANIFEST_PATH = 'cleanup-invalid-review-cards.manifest.json';
const REPORT_PATH = 'cleanup-invalid-review-cards.report.txt';
const COLUMNS = 'id, user_id, category, prompt_sentence, corrected_sentence, context_sentence, '
  + 'explanation, card_format, learner_error_id, suspended, mastered, updated_at';

/** Short, stable, non-reversible key so per-user counts name no account. */
export function userKey(userId) {
  return createHash('sha256').update(String(userId)).digest('hex').slice(0, 10);
}

/**
 * Would this card be created today? Returns the rejection reason, or null when
 * the card would still pass. Pure: no network, no learner text in the result.
 *
 * @param {{ card_format?: string|null, prompt_sentence: string, corrected_sentence: string,
 *           context_sentence?: string|null, explanation?: string|null, category?: string|null,
 *           other_label?: string|null }} card
 * @returns {string|null}
 */
export function invalidCardReason(card) {
  const format = String(card.card_format ?? 'fix_sentence').trim();
  if (format !== 'fix_sentence') return null; // authored key cards are out of scope
  const prompt = String(card.prompt_sentence ?? '');
  const corrected = String(card.corrected_sentence ?? '');
  const context = String(card.context_sentence ?? '') || prompt;

  const guard = falseCorrectionReason(prompt, corrected, context)
    ?? taskTipOnlyReason(prompt, corrected, context)
    ?? correctWeekStructureReason(prompt, corrected, context);
  if (guard) return guard;

  const filtered = evaluateAiCorrectionForCard({
    original: prompt,
    corrected,
    category: String(card.category ?? 'other'),
    otherLabel: card.other_label ?? null,
    contextSentence: card.context_sentence ?? null,
    explanation: String(card.explanation ?? ''),
    requireExplanation: true,
  });
  if (!filtered.ok) return String(filtered.reason);
  return null;
}

/** Which cards this clean-up may remove (see file header for the scope). */
export function inRemovalScope(card) {
  return !card.suspended
    && !card.mastered
    && Boolean(card.learner_error_id)
    && String(card.card_format ?? 'fix_sentence') === 'fix_sentence';
}

/**
 * Group a scan into the removal set and informational counts. Every value is a
 * number or an ID/reason string — never learner text.
 */
export function summarize(cards) {
  const summary = {
    scanned: cards.length,
    removalScope: 0,
    wouldRemove: 0,
    byReason: {},
    byUser: {},
    examples: [],
    skipped: { suspended: 0, mastered: 0, notAiLinked: 0, otherFormat: 0 },
    // Informational: authored answer-key cards are never removed here, but the
    // owner should see how the same validators judge them.
    authored: { open: 0, wouldRemove: 0, byReason: {} },
  };
  for (const card of cards) {
    if (String(card.card_format ?? 'fix_sentence') !== 'fix_sentence') {
      summary.skipped.otherFormat += 1;
      continue;
    }
    if (card.suspended) summary.skipped.suspended += 1;
    else if (card.mastered) summary.skipped.mastered += 1;
    else if (!card.learner_error_id) summary.skipped.notAiLinked += 1;

    if (!inRemovalScope(card)) {
      if (!card.suspended && !card.mastered && !card.learner_error_id) {
        summary.authored.open += 1;
        const authoredReason = invalidCardReason(card);
        if (authoredReason) {
          summary.authored.wouldRemove += 1;
          summary.authored.byReason[authoredReason] = (summary.authored.byReason[authoredReason] ?? 0) + 1;
        }
      }
      continue;
    }
    summary.removalScope += 1;
    const reason = invalidCardReason(card);
    if (!reason) continue;
    summary.wouldRemove += 1;
    summary.byReason[reason] = (summary.byReason[reason] ?? 0) + 1;
    const key = userKey(card.user_id);
    summary.byUser[key] = (summary.byUser[key] ?? 0) + 1;
    if (summary.examples.length < 25) {
      summary.examples.push({ id: card.id, user: key, reason });
    }
  }
  return summary;
}

/** Plain category names for `other` cards (task 37 · F3), from what the card says. */
export const RECLASSIFY_RULES = [
  { category: 'spelling', test: /\b(spell|spelling|misspell|spelled|spelt|double (?:l|t|s|p)|capital letter|uppercase|full stop|punctuation|comma)\b/i },
  { category: 'article', test: /\b(?:article|a\/an|a or an|missing (?:a|an|the)\b|the definite|indefinite)\b/i },
  { category: 'preposition', test: /\b(?:preposition|dependent preposition|after (?:the verb|use)\b|in \/ on \/ at)\b/i },
  { category: 'subject_verb', test: /\b(?:subject.?verb|agreement|he\/she|third person|does he|do he|adds? an s\b|verb ending in s)\b/i },
  { category: 'modal_verb', test: /\b(?:modal|can \/ could|should have|must have|may have|would rather)\b/i },
  { category: 'tense', test: /\b(?:tense|past simple|past participle|present perfect|present continuous|future|used to|was \/ were|did vs do|gerund|infinitive|participle)\b/i },
  { category: 'word_order', test: /\b(?:word order|adjective order|question form|negative form|invert|position of)\b/i },
  { category: 'connector', test: /\b(?:linking word|linker|connector|although|however|because|so that|conjunction)\b/i },
  { category: 'countable_uncountable', test: /\b(?:countable|uncountable|much \/ many|few \/ little|some \/ any)\b/i },
  { category: 'word_choice', test: /\b(?:wrong word|word choice|collocation|phrasal verb|register|synonym)\b/i },
];

/**
 * The new category for an `other` card, or null when the rules cannot tell.
 * Deterministic and offline; the owner approves the run.
 */
export function reclassifyOther(card) {
  if (String(card.category ?? '') !== 'other') return null;
  const text = [card.explanation, card.prompt_sentence, card.corrected_sentence]
    .filter(Boolean).join(' ');
  for (const rule of RECLASSIFY_RULES) {
    if (rule.test.test(text)) return rule.category;
  }
  return null;
}

/** Read every error review card in pages; SELECT only. */
async function scanCards(client) {
  const cards = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client
      .from('error_review_cards')
      .select(COLUMNS)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`Could not read review cards: ${error.message}`);
    cards.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return cards;
}

function reportLines(mode, summary, reclassifyInfo = null) {
  const lines = [
    `mode=${mode}`,
    `project=${EXPECTED_PROJECT_REF}`,
    `scanned=${summary.scanned}`,
    `removal_scope=${summary.removalScope}`,
    `would_remove=${summary.wouldRemove}`,
    'skipped: '
      + Object.entries(summary.skipped).map(([key, value]) => `${key}=${value}`).join(' '),
    'by_reason:',
    ...Object.entries(summary.byReason)
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => `  ${reason}: ${count}`),
    `users_affected=${Object.keys(summary.byUser).length}`,
    'per_user (sha256[:10] of user id):',
    ...Object.entries(summary.byUser)
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => `  ${key}: ${count}`),
    'examples (card id · user key · reason; no learner text):',
    ...summary.examples.map((entry) => `  ${entry.id} · ${entry.user} · ${entry.reason}`),
    `authored_fix_sentence_open=${summary.authored.open} authored_would_remove=${summary.authored.wouldRemove} (informational; never deleted here)`,
    ...Object.entries(summary.authored.byReason)
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => `  authored ${reason}: ${count}`),
    'note: the LLM edit-verifier verdicts are not stored and are not rechecked here.',
  ];
  if (reclassifyInfo) {
    lines.push(
      `reclassify: other_open=${reclassifyInfo.other} would_move=${reclassifyInfo.wouldMove} no_rule_match=${reclassifyInfo.noRuleMatch}`,
      `reclassify_by_target: ${Object.entries(reclassifyInfo.byTarget).map(([key, value]) => `${key}=${value}`).join(' ') || 'none'}`,
    );
  }
  return lines;
}

/** The manifest a dry run leaves behind: IDs and reasons, never learner text. */
function writeManifest(cards) {
  const manifest = {
    projectRef: EXPECTED_PROJECT_REF,
    generatedAt: new Date().toISOString(),
    cards: cards.filter(inRemovalScope)
      .map((card) => ({ id: card.id, updatedAt: card.updated_at, reason: invalidCardReason(card) }))
      .filter((entry) => entry.reason),
  };
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`manifest=${MANIFEST_PATH} cards=${manifest.cards.length}`);
  return manifest;
}

async function runReport(client) {
  const cards = await scanCards(client);
  const summary = summarize(cards);
  // F3 dry run as well: how many `other` cards would move, and to where.
  const otherCards = cards.filter((card) => String(card.category) === 'other' && !card.suspended);
  const byTarget = {};
  let wouldMove = 0;
  for (const card of otherCards) {
    const target = reclassifyOther(card);
    if (!target) continue;
    wouldMove += 1;
    byTarget[target] = (byTarget[target] ?? 0) + 1;
  }
  const text = reportLines('report', summary, {
    other: otherCards.length,
    wouldMove,
    noRuleMatch: otherCards.length - wouldMove,
    byTarget,
  }).join('\n');
  console.log(text);
  // The Actions log is not reachable from every client, so the same text
  // (counts, reasons and card IDs only — never learner words) also goes to a
  // file the workflow posts on the pull request.
  writeFileSync(REPORT_PATH, `${text}\n`);
  writeManifest(cards);
  return summary;
}

/** Refuse to delete more than this without an explicit higher --max. */
export const DEFAULT_MAX_DELETE = 1000;

async function runDelete(client, confirmation, maxDelete = DEFAULT_MAX_DELETE) {
  if (confirmation !== DELETE_CONFIRMATION) {
    throw new Error(`Deleting needs --confirm "${DELETE_CONFIRMATION}".`);
  }
  const cards = await scanCards(client);
  const targets = cards.filter((card) => inRemovalScope(card) && invalidCardReason(card));
  writeManifest(cards);
  if (targets.length > maxDelete) {
    throw new Error(`Refusing to remove ${targets.length} cards (limit ${maxDelete}); review the dry run first.`);
  }
  let removed = 0;
  let skipped = 0;
  for (const card of targets) {
    // The row must be unchanged since this scan and must still fail today.
    const { data, error } = await client
      .from('error_review_cards')
      .select('id, updated_at')
      .eq('id', card.id)
      .eq('updated_at', card.updated_at)
      .maybeSingle();
    if (error || !data) { skipped += 1; continue; }
    const { error: deleteError, data: deleted } = await client
      .from('error_review_cards')
      .delete()
      .eq('id', card.id)
      .eq('updated_at', card.updated_at)
      .select('id');
    if (deleteError || deleted?.length !== 1) throw new Error('Delete stopped mid-run; inspect before retrying.');
    removed += 1;
  }
  console.log(`mode=delete removed=${removed} skipped=${skipped} targets=${targets.length}`);
  return { removed, skipped };
}

async function runReclassify(client, confirmation) {
  if (confirmation !== RECLASSIFY_CONFIRMATION) {
    throw new Error(`Reclassifying needs --confirm "${RECLASSIFY_CONFIRMATION}".`);
  }
  const cards = await scanCards(client);
  const candidates = cards.filter((card) => String(card.category) === 'other' && !card.suspended);
  let moved = 0;
  let stayed = 0;
  let conflicts = 0;
  const byTarget = {};
  for (const card of candidates) {
    const target = reclassifyOther(card);
    if (!target) { stayed += 1; continue; }
    const { error, data: updated } = await client
      .from('error_review_cards')
      .update({ category: target })
      .eq('id', card.id)
      .eq('updated_at', card.updated_at)
      .eq('category', 'other')
      .select('id');
    if (error) { conflicts += 1; continue; } // e.g. unique (user, category, key)
    if (!updated || updated.length !== 1) { conflicts += 1; continue; } // changed since scan
    moved += 1;
    byTarget[target] = (byTarget[target] ?? 0) + 1;
  }
  console.log([
    'mode=reclassify',
    `other_cards=${candidates.length}`,
    `moved=${moved}`,
    `no_rule_match=${stayed}`,
    `conflict_skipped=${conflicts}`,
    `by_target: ${Object.entries(byTarget).map(([key, value]) => `${key}=${value}`).join(' ')}`,
  ].join('\n'));
  return { moved, stayed, conflicts };
}

function parseArgs(argv) {
  const args = { mode: 'report', confirm: '', max: DEFAULT_MAX_DELETE };
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) args.mode = arg.slice('--mode='.length);
    else if (arg.startsWith('--confirm=')) args.confirm = arg.slice('--confirm='.length);
    else if (arg.startsWith('--max=')) {
      const value = Number(arg.slice('--max='.length));
      if (!Number.isInteger(value) || value < 1) throw new Error(`Unknown argument: ${arg}`);
      args.max = value;
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!['report', 'delete', 'reclassify'].includes(args.mode)) throw new Error(`Unknown mode: ${args.mode}`);
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const url = /^https:\/\/[^/\s?#]+$/.test(rawUrl) ? new URL(rawUrl) : null;
  if (!url || url.protocol !== 'https:' || url.hostname !== `${EXPECTED_PROJECT_REF}.supabase.co`
      || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('The production project is not configured.');
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('The service role is not configured.');
  const client = createClient(url.toString(), key, { auth: { persistSession: false } });

  if (args.mode === 'report') await runReport(client);
  else if (args.mode === 'delete') await runDelete(client, args.confirm, args.max);
  else await runReclassify(client, args.confirm);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : '';
    // Fixed messages only: never learner text, account data or provider detail.
    const known = /^Deleting needs --confirm/.test(message)
      || /^Reclassifying needs --confirm/.test(message)
      || /^Refusing to remove \d+ cards/.test(message)
      || /^The production project is not configured\.$/.test(message)
      || /^The service role is not configured\.$/.test(message)
      || /^Unknown (argument|mode):/.test(message)
      || /^Delete stopped mid-run/.test(message)
      || /^Could not read review cards:/.test(message);
    console.error(known ? message : 'Review-card clean-up failed; no changes were made beyond what is logged above.');
    process.exitCode = 1;
  });
}
