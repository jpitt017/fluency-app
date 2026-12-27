export type SpeakingRouteStep = { step: string; language: string };
export type SpeakingRoute = {
  week: number;
  /** The clearer Part 2 prompt for this week. */
  prompt: string;
  /** Numbered route: what to say, with the language for that step. */
  route: SpeakingRouteStep[];
  /** Optional extra language requirement shown under the route. */
  languageNote?: string;
  /** What the learner must not say in the recording, such as real passwords. */
  safetyNote?: string;
  /** After-recording checklist; also shown with the self-check. */
  checklist: string[];
};

export function speakingRouteForWeek(weekNumber: number | null | undefined): SpeakingRoute | null;
