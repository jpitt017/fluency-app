import 'server-only';
import { weekDetails } from './content/week-details.mjs';
import { trialTrack, type ListeningTrack } from './listening-audio';

/**
 * The listening track of a week, with its speakers, or null when the week has no
 * script yet. Weeks 1–4 come from the list in listening-audio.ts. A later week
 * comes from its own course file, which stays on the server: listening-audio.ts
 * is also in the browser, and a draft week must not be.
 *
 * A track here is not audio: resolveTrialAudio() still needs a released row, and
 * the page and the routes still need an open week.
 */
export function listeningTrack(week: number): ListeningTrack | null {
  const early = trialTrack(week);
  if (early) return early;
  const authored = weekDetails.listening.weeks.find((entry) => entry.week === week);
  if (!authored?.script) return null;
  // "Kirsty, presenter (young, light Scottish accent); …" is Kirsty, Scottish.
  const hosts = [...(authored.speakers ?? '').matchAll(/(?:^|; )(\w+)[^(;]*\((?:[^)]*, )?(?:light )?([^),]+) accent\)/g)]
    .map(([, speaker, accent]) => ({ speaker, accent }));
  return { week, hosts };
}
