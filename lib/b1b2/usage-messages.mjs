/**
 * The daily-limit message. It says when the allowance comes back, so a learner
 * knows whether to wait or come back tomorrow (task 34c · E2). Never mentions
 * tiers to pilot or staff learners, and never advertises to them.
 *
 * `retryAfterSeconds` is the seconds until the next Europe/Madrid midnight,
 * which the usage RPC already returns.
 */
export function dailyLimitMessage(tier, pricingEnabled, retryAfterSeconds = null) {
  const hours = Number.isFinite(Number(retryAfterSeconds)) && Number(retryAfterSeconds) > 0
    ? Math.max(1, Math.ceil(Number(retryAfterSeconds) / 3600))
    : null;
  const when = hours
    ? `It resets just after midnight, Spain time (in about ${hours} ${hours === 1 ? 'hour' : 'hours'}).`
    : 'It resets just after midnight, Spain time.';
  const message = `You've done a lot of practice today! ${when}`;
  return tier === 'free' && pricingEnabled ? `${message} You can also upgrade to Pro for more practice.` : message;
}
