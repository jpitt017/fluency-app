/** Task 50: pure helpers and tables for the small model test (tested offline). */
import { parseJsonObjectFromText } from '../../lib/b1b2/groq-json.ts';
import { STOP_MESSAGES } from './budget.mjs';
import { wordProblem } from './words-report.mjs';

const cell = (value) => String(value ?? '–').replace(/\s+/g, ' ').trim().replaceAll('|', '\\|') || '–';
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`)];
const short = (value, max = 160) => { const line = String(value ?? '').replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max)}…` : line; };

/** Why one recorded answer was not usable JSON, or null when it was. */
export function brokenJsonReason(call) {
  if (call.error) {
    if (call.error.code !== 'json_validate_failed' && !/validate json/i.test(call.error.message)) return null;
    const text = call.error.failedGeneration;
    return `Groq refused the answer as invalid JSON: ${text ? `“${short(text)}”` : 'the answer was empty'}${call.error.message ? ` (${short(call.error.message)})` : ''}`;
  }
  try { parseJsonObjectFromText(call.content); return null; } catch (cause) {
    const spent = `${call.outputTokens ?? '?'} tokens used${call.reasoningTokens == null ? '' : `, ${call.reasoningTokens} of them on thinking`}`;
    if (call.finishReason === 'length') return `cut off at the limit of ${call.limit} tokens (${spent})${call.content ? `: “${short(call.content)}”` : ', before any answer'}`;
    if (!call.content?.trim()) return `empty answer (finish reason: ${call.finishReason ?? 'none'}; ${spent})`;
    return `${cause.message} (finish reason: ${call.finishReason ?? 'none'}; ${spent}): “${short(call.content)}”`;
  }
}

/** Spread neighbours over different texts: the list puts near-twins side by side. */
export function correctEnglishTexts(sentences, count = 14) {
  return Array.from({ length: count }, (_, index) => ({
    id: `C${index + 1}`, week: (index % 4) + 1, sentences: sentences.filter((_sentence, at) => at % count === index),
  }));
}

const plain = (value) => String(value ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const letters = (value) => plain(value).toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '').replace(/\s+/g, ' ').trim();

/** Every sentence that is not word for word the same in the final text. */
export function changedSentences(sentences, finalText) {
  const from = sentences.flatMap((sentence, index) => plain(sentence).split(' ').map((text) => ({ text, index })));
  const to = plain(finalText).split(' ').filter(Boolean);
  const best = Array.from({ length: from.length + 1 }, () => new Uint16Array(to.length + 1));
  for (let i = from.length - 1; i >= 0; i -= 1) for (let j = to.length - 1; j >= 0; j -= 1) {
    best[i][j] = from[i].text === to[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  }
  const after = sentences.map(() => []);
  let i = 0; let j = 0;
  while (i < from.length || j < to.length) {
    if (i < from.length && j < to.length && from[i].text === to[j]) { after[from[i].index].push(to[j]); i += 1; j += 1; continue; }
    // One changed stretch: its new words belong to the sentence that lost words,
    // or, when nothing was lost, to the sentence being read.
    const start = i; const added = [];
    while ((i < from.length || j < to.length) && !(i < from.length && j < to.length && from[i].text === to[j])) {
      if (j < to.length && (i === from.length || best[i][j + 1] >= best[i + 1][j])) { added.push(to[j]); j += 1; } else i += 1;
    }
    const owner = i > start ? from[start].index : (from[start - 1] ?? from[0]).index;
    const nextStarts = i === start && from[start] && from[start].index !== owner && !/[.!?]$/.test(added.at(-1) ?? '');
    after[nextStarts ? from[start].index : owner].push(...added);
  }
  return sentences.flatMap((sentence, index) => {
    const now = after[index].join(' ');
    return now === plain(sentence) ? [] : [{ index, before: sentence, after: now, wordsChanged: letters(now) !== letters(sentence) }];
  });
}

/** Which sentences a suggestion is about (a short span can stand in several). */
export const sentencesOf = (sentences, original) => sentences.flatMap((sentence, index) => {
  const a = plain(sentence).toLowerCase(); const b = plain(original).toLowerCase();
  return b && (a.includes(b) || b.includes(a)) ? [index] : [];
});

export const realSuggestion = (item) => Boolean(plain(item?.original) && plain(item?.corrected_sentence) && plain(item.original) !== plain(item.corrected_sentence));

export function wordsTables(rows, models, runs) {
  const label = (model) => model.replace('openai/', '');
  const ids = [...new Set(rows.map(({ item }) => item.id))];
  const of = (id, model) => rows.filter((row) => row.item.id === id && row.model === model);
  const right = (id, model) => of(id, model).filter((row) => !wordProblem(row)).length;
  const always = (model) => ids.filter((id) => right(id, model) === runs).length;
  const broken = rows.filter((row) => row.jsonReason);
  return ['## 1. Saved-word meanings', '',
    ...table(['Model', `Right in all ${runs} runs`, 'Answers that passed', 'Broken JSON', 'Not asked or no answer'], models.map((model) => {
      const mine = rows.filter((row) => row.model === model);
      const unanswered = mine.filter((row) => row.error && !row.jsonReason).length;
      return [label(model), `${always(model)} of ${ids.length}`, `${mine.filter((row) => !wordProblem(row)).length} of ${mine.length}`, mine.filter((row) => row.jsonReason).length, unanswered];
    })), '', 'These are automatic checks of the card and the kind of word. Please read the meanings and the Spanish.', '',
    ...table(['Word tapped', ...models.map(label), 'Sentence'], ids.map((id) => {
      const { item } = rows.find((row) => row.item.id === id);
      return [item.tap, ...models.map((model) => `${right(id, model)}/${runs}`), item.sentence];
    })), '', '### Broken JSON and its reason', '',
    ...(broken.length ? broken.map((row) => `- ${row.item.tap}, ${label(row.model)}, run ${row.run}: ${cell(row.jsonReason)}`) : ['None.']), '',
    '### Every answer', '',
    ...table(['Word tapped', 'Model', 'Run', 'Card', 'Kind', 'Meaning', 'Spanish', 'Check'], ids.flatMap((id) => models.flatMap((model) => of(id, model).map((row) => {
      const name = row.raw?.name === true;
      return [row.item.tap, label(model), row.run, name ? '(a name: cannot be saved)' : row.raw?.card, name ? '–' : row.raw?.kind,
        name ? '–' : row.raw?.meaning, name ? '–' : row.raw?.spanish, wordProblem(row) ? `✗ ${wordProblem(row)}` : '✓'];
    })))), ''];
}

export function correctEnglishTables(results, total) {
  const skills = ['speaking', 'writing'];
  const of = (skill) => results.filter((item) => item.skill === skill);
  const sum = (list, count) => list.reduce((all, item) => all + count(item), 0);
  const size = (item) => item.sentences.length;
  const changes = (skill) => of(skill).flatMap((item) => item.changes);
  const row = (name, value) => [name, ...skills.map(value)];
  const list = (items) => (items.length ? items : ['None.']);
  const out = ['## 2. Correct English (gpt-oss-120b, one run)', '',
    ...table(['', 'Speaking', 'Writing'], [
      row('Correct sentences in the test', () => total),
      row('Fully checked', (skill) => sum(of(skill).filter((item) => item.status === 'checked'), size)),
      row('Partly checked (one of the AI calls failed)', (skill) => sum(of(skill).filter((item) => item.status === 'partly checked'), size)),
      row('**Words changed: a wrong correction**', (skill) => changes(skill).filter((item) => item.wordsChanged).length),
      row('… of these, started by our own rules, not by the model', (skill) => changes(skill).filter((item) => item.wordsChanged && item.startedBy === 'our rule').length),
      row('Only a capital or punctuation changed', (skill) => changes(skill).filter((item) => !item.wordsChanged && !item.fixOnly).length),
      row('Shown as a fix but not changed in Better', (skill) => changes(skill).filter((item) => item.fixOnly).length),
      row('Model suggestions stopped by our checks', (skill) => sum(of(skill), (item) => item.suggestions.filter((entry) => !entry.reachedLearner).length)),
      row('Second opinion unavailable (texts)', (skill) => of(skill).filter((item) => item.unverified).length),
    ]), '', 'The sentences in one text are not connected, so please judge each change yourself.', ''];
  for (const skill of skills) {
    const name = skill === 'speaking' ? 'Speaking' : 'Writing';
    out.push(`### ${name}: every change to correct English`, '');
    const rows = of(skill).flatMap((item) => item.changes.map((change) => [item.id, change.before, change.fixOnly ? `(fix shown) ${change.after}` : change.after, change.wordsChanged ? 'words' : change.fixOnly ? 'fix only' : 'capital or punctuation', change.startedBy, change.reason]));
    out.push(...(rows.length ? table(['Text', 'Correct sentence', 'After', 'Type', 'Started by', 'Reason given'], rows) : ['None.']), '');
    out.push(`### ${name}: suggestions stopped by our checks`, '');
    const stopped = of(skill).flatMap((item) => item.suggestions.filter((entry) => !entry.reachedLearner).map((entry) => [item.id, entry.original, entry.corrected, entry.explanation, entry.stoppedBy]));
    out.push(...(stopped.length ? table(['Text', 'Words', 'Suggestion', 'Reason given', 'First check that stopped it'], stopped) : ['None.']), '');
  }
  const failed = results.flatMap((item) => (item.failedCalls ?? []).map((reason) => `- ${item.id} ${item.skill}: ${cell(reason)}`));
  out.push('### AI calls that failed', '', ...list(failed), '');
  return out;
}

/** "I've lived" is the same fix as "I have lived". */
const sameFix = (value) => letters(plain(value).replace(/\b(I|you|we|they)'ve\b/gi, '$1 have').replace(/\b(I|you|we|they|he|she|it)'ll\b/gi, '$1 will'));

/** Each real mistake with what the learner would see: right, changed or left. */
export function mistakeRows(results, wanted) {
  return results.flatMap(({ skill, sentences, changes }) => sentences.map((text, index) => {
    const item = wanted.find((entry) => entry.text === text);
    const after = changes.find((change) => change.index === index && !change.fixOnly)?.after ?? text;
    return { ...item, skill, after, result: sameFix(after) === sameFix(item.wanted) ? 'corrected' : sameFix(after) === sameFix(text) ? 'not corrected' : 'changed in another way' };
  }));
}

export function mistakeTables(results, wanted) {
  const rows = mistakeRows(results.filter((item) => item.status === 'checked'), wanted);
  const count = (skill, result) => rows.filter((row) => row.skill === skill && row.result === result).length;
  const missed = rows.filter((row) => row.result !== 'corrected');
  return ['## 3. Real mistakes: are they still corrected? (gpt-oss-120b, one run)', '',
    ...table(['', 'Speaking', 'Writing'], [['Real mistakes in the test', wanted.length, wanted.length],
      ...['corrected', 'changed in another way', 'not corrected'].map((result) => [result, count('speaking', result), count('writing', result)])]), '',
    ...(missed.length ? table(['Kind', 'Skill', 'Text', 'Wanted', 'What the learner sees', 'Result'], missed.map((row) => [row.group, row.skill, row.text, row.wanted, row.after, row.result])) : ['Every one was corrected.']), ''];
}

export function task50Report({ words, models, runs, english, mistakes, wanted, sentenceTotal, budget }) {
  const { state } = budget;
  const cost = Object.entries(state.byModel).map(([model, use]) => `${model.replace('openai/', '')}: ${use.requests} requests, $${use.usd.toFixed(3)}`).join('; ');
  return `${['# Task 50: small model test', '',
    ...(state.stopped ? [`> **${STOP_MESSAGES[state.stopped]}** The results below are not complete.`, ''] : []),
    `Cost: $${state.spentUsd.toFixed(3)} at the most, of a $${state.limitUsd.toFixed(2)} budget (${cost || 'no requests charged'}).`, '',
    ...wordsTables(words, models, runs), ...correctEnglishTables(english, sentenceTotal), ...mistakeTables(mistakes, wanted)].join('\n')}\n`;
}
