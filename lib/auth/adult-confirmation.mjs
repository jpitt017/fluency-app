/**
 * Task 47 · item 8: Fluency Studio is for adults (18+).
 *
 * Google's Gemini API terms require users to be 18 or over and forbid use in a
 * service directed to, or likely to be accessed by, under-18s. The
 * confirmation is a self-declaration kept in the login account's own
 * Supabase Auth `user_metadata` — no new database column or migration.
 *
 *   - sign-up sends it with `auth.signUp({ options: { data } })`;
 *   - an existing account without it sees a one-time, non-blocking
 *     confirmation (`AdultConfirmationBanner`), which saves it with
 *     `auth.updateUser({ data })`. Nothing is locked while it is unanswered.
 *
 * Plain `.mjs` so unit tests import it with no build step.
 */

export const ADULT_CONFIRMATION_FIELD = 'adult_confirmed_at';
export const ADULT_CONFIRMATION_VERSION = 1;

export const ADULT_CHECKBOX_LABEL = 'I am 18 or over. Fluency Studio is for adults only.';
export const ADULT_REQUIRED_MESSAGE = 'Please confirm that you are 18 or over. Fluency Studio is for adults only.';
export const ADULT_BANNER_TEXT = 'Fluency Studio is for adults (18+). Please confirm that you are 18 or over.';
export const ADULT_BANNER_BUTTON = 'I am 18 or over';
export const ADULT_UNDER_18_TEXT = 'Under 18? Please stop using Fluency Studio. You can delete your data on the Privacy page.';

/** Task 49 · 7.3: shown on the registration page and at the start of placement. */
export const ADULT_COURSE_TEXT = 'This course is for adults (18+).';
/** The required tick in Teacher Console → Give pilot access. */
export const ADULT_TEACHER_LABEL = 'Learner is 18 or over (confirmed)';
export const ADULT_TEACHER_REQUIRED_MESSAGE = 'Please confirm that the learner is 18 or over. If you cannot see the box, refresh the page.';

/** The metadata saved when a teacher confirms it: when, and who. Kept in
 * `app_metadata`, which only the server can write, so it cannot be forged. */
export function teacherAdultConfirmationMetadata(teacherId, now = new Date()) {
  return { ...adultConfirmationMetadata(now), adult_confirmed_by: teacherId };
}

/** The metadata saved when someone confirms they are 18 or over. */
export function adultConfirmationMetadata(now = new Date()) {
  return {
    [ADULT_CONFIRMATION_FIELD]: now.toISOString(),
    adult_confirmation_version: ADULT_CONFIRMATION_VERSION,
  };
}

/** True when the account's metadata holds a valid 18+ confirmation. */
export function isAdultConfirmed(metadata) {
  const value = metadata?.[ADULT_CONFIRMATION_FIELD];
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}
