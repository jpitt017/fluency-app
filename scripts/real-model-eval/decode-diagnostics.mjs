/**
 * Task 39 · C1: read the diagnostics a workflow run posts to the PR back into
 * a `results.json`.
 *
 * The run already posts the compressed diagnostics as PR comments (gzip +
 * base64 in a fenced block) so a reviewer can replay a run without the Actions
 * artefact, which needs a browser download. This is the other half of that
 * round trip, and it is what makes the numbers quotable in a review without
 * spending another token.
 *
 * Usage:
 *   node scripts/real-model-eval/decode-diagnostics.mjs comment.md out.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';

/** Pulls the fenced payloads out of one or more comment bodies, in order. */
export function diagnosticsPayload(markdown) {
  const chunks = [...String(markdown).matchAll(/```\n([A-Za-z0-9+/=\n]+?)\n```/g)].map((match) => match[1].replace(/\n/g, ''));
  if (!chunks.length) throw new Error('No fenced diagnostic payload found');
  return chunks.join('');
}

/** Decodes the payload to the object the run wrote. */
export function decodeDiagnostics(markdown) {
  const raw = gunzipSync(Buffer.from(diagnosticsPayload(markdown), 'base64')).toString('utf8');
  return JSON.parse(raw);
}

const isEntry = process.argv[1] && new URL(import.meta.url).pathname === resolve(process.argv[1]);
if (isEntry) {
  const [, , input, output] = process.argv;
  if (!input || !output) {
    console.error('Usage: decode-diagnostics.mjs <comment.md> <results.json>');
    process.exitCode = 1;
  } else {
    const data = decodeDiagnostics(readFileSync(resolve(input), 'utf8'));
    writeFileSync(resolve(output), JSON.stringify(data, null, 2));
    console.log(`Wrote ${output}: ${data.results?.length ?? 0} runs, ${data.ledgers?.length ?? 0} ledgers.`);
  }
}
