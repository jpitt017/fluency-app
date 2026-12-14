import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { diagnosticsPayload, decodeDiagnostics } from '../../scripts/real-model-eval/decode-diagnostics.mjs';

function commentFor(data, size = 4000) {
  const payload = gzipSync(Buffer.from(JSON.stringify(data))).toString('base64');
  const chunks = payload.match(new RegExp(`.{1,${size}}`, 'g'));
  return chunks.map((chunk, index) => `Fixture diagnostics for run 1 ${index + 1}/${chunks.length} (gzip base64; synthetic fixtures only)\n\n\`\`\`\n${chunk}\n\`\`\``).join('\n\n');
}

test('the posted diagnostics decode back to what the run wrote', () => {
  const data = { runs: 3, results: [{ id: 'F22', provider: 'gemini' }], ledgers: [{ id: 'F22', summary: 'kept' }] };
  assert.deepEqual(decodeDiagnostics(commentFor(data)), data);
});

test('a payload split across several comments is joined in order', () => {
  const data = { results: Array.from({ length: 200 }, (_, i) => ({ id: `F${i}`, text: 'x'.repeat(50) })) };
  const joined = commentFor(data, 500);
  assert.ok(joined.split('```').length > 3, 'the sample really spans comments');
  assert.deepEqual(decodeDiagnostics(joined), data);
});

test('a comment with no payload fails loudly instead of returning empty data', () => {
  assert.throws(() => decodeDiagnostics('Just a normal PR comment.'), /No fenced diagnostic payload/);
  assert.throws(() => diagnosticsPayload(''), /No fenced diagnostic payload/);
});
