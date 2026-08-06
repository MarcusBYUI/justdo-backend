// Plan constants — single source of truth for pricing and limits.
// (Also referenced by the billing config endpoint and the project limit check.)
module.exports = {
  PRO_PRICE_NGN: 7999, // ₦7,999 per month
  FREE_PROJECT_LIMIT: 1, // free plan allows one project (matches pricing page)
  SUBSCRIPTION_DAYS: 30, // one payment grants 30 days of pro
};
