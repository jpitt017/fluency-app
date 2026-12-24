/**
 * One quick check's clip, sent from this site so that its address never says
 * which line it came from. iPhones ask for audio in byte ranges and play nothing
 * without a 206 answer, so ranges are handled here.
 *
 * @param {string} clipUrl
 * @param {string | null} range
 * @param {typeof fetch} [fetchImpl]
 */
export async function sayItAudioResponse(clipUrl, range, fetchImpl = fetch) {
  let bytes;
  try {
    const clip = await fetchImpl(clipUrl, { signal: AbortSignal.timeout(10_000) });
    if (!clip.ok) throw new Error(`HTTP ${clip.status}`);
    bytes = new Uint8Array(await clip.arrayBuffer());
  } catch (error) {
    console.error('[say-it-audio] clip unavailable:', error);
    return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
  const headers = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=3600' };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (!asked || (!asked[1] && !asked[2])) return new Response(bytes, { headers });
  const start = asked[1] ? Number(asked[1]) : Math.max(0, bytes.length - Number(asked[2]));
  const end = asked[1] && asked[2] ? Math.min(Number(asked[2]), bytes.length - 1) : bytes.length - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.length}` } });
  return new Response(bytes.slice(start, end + 1), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${bytes.length}` } });
}
