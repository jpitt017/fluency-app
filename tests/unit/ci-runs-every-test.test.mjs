// Every unit test file must really run in CI. Three task39 files once did not:
// their command was split over lines with "\" but without "run: |". YAML then
// joins the lines with spaces, the shell looks for " tests/unit/…" (with a space
// in the name), and `node --test` ignores a name that it cannot find.
import assert from 'node:assert/strict';
import { globSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** All `run` commands of a workflow, as the shell receives them. */
function commands(source) {
  return Object.values(YAML.parse(source).jobs ?? {}).flatMap((job) => (job.steps ?? []).map((step) => step.run).filter(Boolean));
}
/** A "\" before a space: the line break after it was lost. */
const lostLineBreaks = (source) => commands(source).filter((run) => /\\[ \t]/.test(run));

/** Unit test files that `node --test` is really given. */
function unitTestFiles(source) {
  return commands(source)
    .flatMap((run) => run.replace(/\\\n/g, ' ').split('\n'))
    .filter((line) => /^\s*node\s.*--test\s/.test(line))
    .flatMap((line) => [...line.matchAll(/(?<!\\)\s(tests\/unit\/\S+)/g)].map((match) => match[1]));
}

const workflows = readdirSync(`${ROOT}.github/workflows`).filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, source: readFileSync(`${ROOT}.github/workflows/${name}`, 'utf8') }));
const ci = workflows.find((workflow) => workflow.name === 'ci.yml').source;

test('no workflow command has lost its line breaks', () => {
  for (const { name, source } of workflows) assert.deepEqual(lostLineBreaks(source), [], `${name}: use "run: |" when a command has more than one line`);
});

test('ci.yml runs every unit test file, and names no file that is missing', () => {
  const run = new Set();
  for (const pattern of unitTestFiles(ci)) {
    const found = globSync(pattern, { cwd: ROOT });
    assert.ok(found.length, `ci.yml names ${pattern}, but there is no such file`);
    for (const file of found) run.add(file.replaceAll('\\', '/'));
  }
  const all = readdirSync(`${ROOT}tests/unit`).filter((name) => name.endsWith('.test.mjs')).map((name) => `tests/unit/${name}`);
  assert.deepEqual(all.filter((file) => !run.has(file)), [], 'add these files to a step in .github/workflows/ci.yml');
});

test('this check finds the old mistake, and accepts the right way', () => {
  const step = (run) => `jobs:\n  a:\n    steps:\n      - run: ${run}\n`;
  const lines = 'node --test tests/unit/a.test.mjs \\\n            tests/unit/b.test.mjs';
  const wrong = step(lines);
  assert.equal(lostLineBreaks(wrong).length, 1);
  assert.deepEqual(unitTestFiles(wrong), ['tests/unit/a.test.mjs']);
  const right = step(`|\n          ${lines}`);
  assert.equal(lostLineBreaks(right).length, 0);
  assert.deepEqual(unitTestFiles(right), ['tests/unit/a.test.mjs', 'tests/unit/b.test.mjs']);
});
