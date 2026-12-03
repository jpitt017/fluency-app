import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  deletionFenceRelevant,
  isE2ESpec,
  selectAffectedE2ESpecs,
} from './lib/affected-e2e-specs.mjs';

/**
 * CI entry point for PR test selection. Writes GitHub step outputs:
 *   full=true|false
 *   specs=space-separated spec paths (empty when nothing is affected)
 *   count=N
 *   run_ai_logging=true|false
 *   run_deletion_fence=true|false
 *
 * Non-PR events always select the full suite. PRs use the merge-base diff, so
 * only files changed by the PR are considered.
 */

function walk(dir, root = process.cwd()) {
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) files.push(...walk(full, root));
    else files.push(path.relative(root, full).split(path.sep).join('/'));
  }
  return files;
}

function changedFilesFromGit(base, head) {
  if (!base || !head) throw new Error('Pull-request E2E selection needs both base and head SHAs');
  const output = execFileSync('git', ['diff', '--name-only', `${base}...${head}`], { encoding: 'utf8' });
  return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

export function selectE2EScope({ env = process.env, cwd = process.cwd() } = {}) {
  const event = env.E2E_EVENT_NAME || 'pull_request';
  const specFiles = walk(path.join(cwd, 'tests/e2e'), cwd).filter(isE2ESpec).sort();
  const appFiles = walk(path.join(cwd, 'src/app'), cwd);

  let selection;
  if (event !== 'pull_request' || env.E2E_AFFECTED_FULL === 'true') {
    selection = { full: true, specs: specFiles, reason: event === 'pull_request' ? 'forced full run' : `${event} runs the full suite`, matched: [] };
  } else {
    const changed = changedFilesFromGit(env.E2E_BASE_SHA, env.E2E_HEAD_SHA || 'HEAD');
    selection = selectAffectedE2ESpecs({
      changedFiles: changed,
      specFiles,
      appFiles,
      readFile: (file) => readFileSync(path.join(cwd, file), 'utf8'),
      fileExists: (file) => {
        const full = path.join(cwd, file);
        return existsSync(full) && statSync(full).isFile();
      },
    });
    selection.changedFiles = changed;
  }

  const specs = selection.full ? specFiles : selection.specs;
  const runAiLogging = selection.full || specs.some((spec) => spec.endsWith('/ai-request-logging.spec.mjs'));
  const runDeletionFence = selection.full
    || deletionFenceRelevant(selection.changedFiles ?? [])
    || specs.some((spec) => /(?:retryable-data-deletion|week-speaking-feedback)\.spec\.mjs$/.test(spec));

  return {
    ...selection,
    specs,
    count: specs.length,
    runAiLogging,
    runDeletionFence,
  };
}

function writeOutputs(scope) {
  const lines = [
    `full=${scope.full ? 'true' : 'false'}`,
    `specs=${scope.specs.join(' ')}`,
    `count=${scope.count}`,
    `run_ai_logging=${scope.runAiLogging ? 'true' : 'false'}`,
    `run_deletion_fence=${scope.runDeletionFence ? 'true' : 'false'}`,
  ];
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) appendFileSync(outputFile, `${lines.join('\n')}\n`);
  console.log(`E2E scope: ${scope.full ? 'full suite' : `${scope.count} affected spec(s)`} — ${scope.reason}`);
  for (const line of lines) console.log(line);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    writeOutputs(selectE2EScope());
  } catch (error) {
    console.error(`::error title=E2E spec selection::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}