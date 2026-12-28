/**
 * For `node --import`: the command line runs for real, but every request stays
 * here and is written to FAKE_REQUESTS, one per line. No service is called.
 */
import { appendFileSync } from 'node:fs';

globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  const voice = url.startsWith('https://api.elevenlabs.io/');
  appendFileSync(process.env.FAKE_REQUESTS, `${JSON.stringify({ url, text: voice ? JSON.parse(init.body).text : null })}\n`);
  if (voice) return new Response(Buffer.alloc(4_800, 1));
  return Response.json({ Id: '1', Key: 'fake' });
};
