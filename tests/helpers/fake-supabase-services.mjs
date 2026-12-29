/**
 * For `node --import`: the release and revoke modes run for real, but every
 * request stays in this process. Storage keeps what is uploaded. Every request
 * is written to FAKE_REQUESTS, one per line, with the hash of its body.
 *
 *   FAKE_ROW      the payload of the syllabus_week_details row, or "none"
 *   FAKE_REVIEW   what every file in the private review bucket contains
 */
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const chunks = [1, 2, 3].map((index) => ({ chunk: `Sentence ${index}`, listenFor: 'kept' }));
const { FAKE_ROW, FAKE_REVIEW, FAKE_REQUESTS } = process.env;
const payload = FAKE_ROW ? (FAKE_ROW === 'none' ? null : JSON.parse(FAKE_ROW)) : { title: 'kept', speaking: { prompt: 'kept', shadowingChunks: chunks } };
const online = new Map();

globalThis.fetch = async (input, init = {}) => {
  const { pathname, search } = new URL(String(input?.url ?? input));
  const method = init.method ?? 'GET';
  const json = pathname.startsWith('/rest/') || method === 'DELETE';
  let body = null;
  if (init.body) body = json ? JSON.parse(init.body) : createHash('sha256').update(init.body).digest('hex');
  if (body?.released_at) body.released_at = 'now';
  appendFileSync(FAKE_REQUESTS, `${JSON.stringify({ method, path: pathname + search, body })}\n`);

  const publicFile = pathname.split('/object/public/')[1];
  if (publicFile) return online.has(publicFile) ? new Response(online.get(publicFile)) : new Response('', { status: 400 });
  if (pathname.startsWith('/rest/v1/syllabus_week_details')) return Response.json(method === 'GET' && payload ? [{ payload }] : []);
  if (pathname.startsWith('/rest/v1/listening_audio_trials')) return Response.json(method === 'GET' ? [{ week: 0, duration_seconds: 140 }] : []);
  if (method === 'DELETE') return Response.json(body.prefixes.map((name) => ({ name })));
  const file = pathname.split('/storage/v1/object/')[1];
  if (method === 'GET') return new Response(FAKE_REVIEW ?? `reviewed ${file}`);
  online.set(file, init.body);
  return Response.json({ Id: '1', Key: file });
};
