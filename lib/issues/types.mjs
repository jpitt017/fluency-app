/** The types of report, as staff read them on the Issues tab and in the email. */
export const ISSUE_TYPE_LABELS = Object.freeze({
  broken: 'Something is broken',
  unclear: "I don't understand",
  feedback: 'The feedback is wrong',
  idea: 'An idea',
});

/** Reports of one type about one page share an email for this long. */
export const ISSUE_EMAIL_GROUP_MINUTES = 10;

/**
 * How long the daily job keeps trying to email a report that is not "broken".
 * Older ones were sent before these emails existed, so they stay on the Issues
 * tab and never arrive all at once.
 */
export const ISSUE_EMAIL_RETRY_DAYS = 3;

export function issueEmailRetryFrom(now = Date.now()) {
  return new Date(now - ISSUE_EMAIL_RETRY_DAYS * 86_400_000).toISOString();
}

/** True while an email for this report has not gone out but still can. */
export function issueEmailWaiting(issue, now = Date.now()) {
  if (issue.email_sent_at) return false;
  return issue.type === 'broken' || Date.parse(issue.created_at) >= Date.parse(issueEmailRetryFrom(now));
}
