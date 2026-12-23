/**
 * The daily-limit message (Task 49 · 7.4). The allowance comes back at the next
 * Europe/Madrid midnight, so "tomorrow" is always right. Never mentions tiers
 * to pilot or staff learners, and never advertises to them.
 */
export const DAILY_LIMIT_TEXT = "You've used today's AI feedback. You can practise again tomorrow.";

export function dailyLimitMessage(tier, pricingEnabled) {
  return tier === 'free' && pricingEnabled
    ? `${DAILY_LIMIT_TEXT} You can also upgrade to Pro for more practice.`
    : DAILY_LIMIT_TEXT;
}
