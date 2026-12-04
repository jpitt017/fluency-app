/** The learner-facing "form box" for a past or present perfect card. */
export type PerfectFormBox = {
  verb: string;
  tense: 'past' | 'present';
  continuous: boolean;
  pattern: string;
  forms: string;
  example: string;
  /** One-line version used in the feedback card. */
  line: string;
  /** Pronunciation of the contracted example, where the teacher list has IPA. */
  sayIt: { written: string; ipa: string } | null;
  /** Another verb from the same irregular group. */
  like: string | null;
};