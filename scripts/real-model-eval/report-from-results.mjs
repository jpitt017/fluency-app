/**
 * Task 39 · C1: regenerate the report from a saved `results.json`.
 *
 * A long evaluation runs on whatever commit it was dispatched from. If the
 * report format improves afterwards, the numbers are still valid — the prompts,
 * guards and verifier are the same — so this rebuilds `results.md` and the
 * review worksheet from the artifact instead of re-spending tokens.
 *
 * Usage:
 *   node --conditions=react-server --experimental-strip-types \
 *     --experimental-loader ./scripts/real-model-eval/loader.mjs \
 *     scripts/real-model-eval/report-from-results.mjs <results.json> [outDir]
 *
 * Fields a newer report knows and an older result file lacks (jsonFailures,
 * callLatencyMs) print as "—" rather than as a zero that would read as good
 * news.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildReport } from './report.mjs';
import { buildWorksheet, worksheetMarkdown } from './review.mjs';
import { expected } from '../../tests/fixtures/speaking/task34b-expected.mjs';
import { expectedPairs } from '../../tests/fixtures/speaking/task34c-real-model.mjs';
import * as f22 from '../../tests/fixtures/speaking/task34e_f22_girona.mjs';
import * as f23 from '../../tests/fixtures/speaking/task34f-clause-scope.mjs';
import { F24 as f24 } from '../../tests/fixtures/speaking/task34f-clause-scope.mjs';
import { HOTFIX41C_FIXTURES as hotfix41c } from '../../tests/fixtures/speaking/hotfix41c.mjs';

/** The parts of a saved results file the report needs, with old files accepted. */
export function reportFromSaved(saved) {
  const results = saved?.results ?? [];
  const ledgers = saved?.ledgers ?? [];
  const skipped = saved?.skipped ?? [];
  // Older files have no `availability`; name the providers that actually ran.
  const availability = saved?.availability ?? (saved?.providers ?? []).map((provider) => ({
    id: provider.id, label: provider.label ?? provider.id, model: provider.model ?? 'unknown',
  }));
  // A saved ledger keeps its evidence; the fixture file supplies the expected
  // spans it needs, so an artifact is re-classified by today's rules instead
  // of frozen with the code that wrote it. Only the fixture data is read here,
  // not the driver (which pulls in the whole pipeline).
  const expectedById = new Map(Object.entries(expected));
  expectedById.set('F22', expectedPairs(f22));
  expectedById.set('F23', expectedPairs(f23));
  expectedById.set('F24', expectedPairs(f24));
  for (const [id, fixture] of Object.entries(hotfix41c)) expectedById.set(id, expectedPairs(fixture));
  const report = buildReport({
    results,
    ledgers,
    expectedFor: (ledger) => expectedById.get(ledger.id) ?? [],
    skipped,
    availability,
    verifierSwap: Boolean(saved?.verifierSwap ?? results.some((row) => row.swap)),
    runsPerFixture: saved?.runs ?? 3,
  });
  return { report, worksheet: buildWorksheet(results) };
}

const isEntry = process.argv[1] && new URL(import.meta.url).pathname === resolve(process.argv[1]);
if (isEntry) {
  const [, , input, outDirArg] = process.argv;
  if (!input) {
    console.error('Usage: report-from-results.mjs <results.json> [outDir]');
    process.exitCode = 1;
  } else {
    const saved = JSON.parse(readFileSync(resolve(input), 'utf8'));
    const { report, worksheet } = reportFromSaved(saved);
    const outDir = resolve(outDirArg ?? dirname(input));
    mkdirSync(outDir, { recursive: true });
    writeFileSync(`${outDir}/results.md`, report.markdown);
    writeFileSync(`${outDir}/review-worksheet.md`, worksheetMarkdown(worksheet));
    console.log(`Rebuilt ${outDir}/results.md from ${resultsLength(saved)} runs (worksheet rows: ${worksheet.length}).`);
  }
}

function resultsLength(saved) {
  return (saved?.results ?? []).length;
}
