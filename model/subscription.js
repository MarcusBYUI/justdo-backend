const { query } = require("./query");
const { SUBSCRIPTION_DAYS } = require("../config/plans");
const { setPlan } = require("./user");

const findById = (id) =>
  query("SELECT * FROM subscriptions WHERE id = ? LIMIT 1", [id]).then(
    (rows) => rows[0] || null
  );

const findLatestByUser = (userId) =>
  query(
    "SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1",
    [userId]
  ).then((rows) => rows[0] || null);

const findByReference = (reference) =>
  query(
    "SELECT * FROM subscriptions WHERE paystack_reference = ? ORDER BY id DESC LIMIT 1",
    [reference]
  ).then((rows) => rows[0] || null);

/**
 * Reuse an abandoned pending row (updates its reference) or create a new one.
 * @returns {Promise<number>} the subscription row id
 */
const upsertPending = (userId, reference, amount) =>
  query(
    "SELECT id FROM subscriptions WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
    [userId]
  ).then((rows) => {
    if (rows[0]) {
      return query("UPDATE subscriptions SET paystack_reference = ? WHERE id = ?", [
        reference,
        rows[0].id,
      ]).then(() => rows[0].id);
    }
    return query(
      "INSERT INTO subscriptions (user_id, plan, status, amount_ngn, paystack_reference) VALUES (?, 'pro', 'pending', ?, ?)",
      [userId, amount, reference]
    ).then((result) => result.insertId);
  });

/**
 * Activate a subscription for SUBSCRIPTION_DAYS. If `baseEndsAt` (an existing
 * pro period end, e.g. renewal mid-period) is given, the new period extends it.
 */
const activate = (id, baseEndsAt = null) =>
  baseEndsAt
    ? query(
        "UPDATE subscriptions SET status = 'active', started_at = NOW(), ends_at = DATE_ADD(?, INTERVAL ? DAY) WHERE id = ?",
        [baseEndsAt, SUBSCRIPTION_DAYS, id]
      )
    : query(
        "UPDATE subscriptions SET status = 'active', started_at = NOW(), ends_at = DATE_ADD(NOW(), INTERVAL ? DAY) WHERE id = ?",
        [SUBSCRIPTION_DAYS, id]
      );

const markCancelled = (id) =>
  query("UPDATE subscriptions SET status = 'cancelled' WHERE id = ?", [id]);

const markExpired = (id) =>
  query("UPDATE subscriptions SET status = 'expired' WHERE id = ?", [id]);

/**
 * Effective plan for a user: 'pro' while an active (or cancelled-but-still-valid)
 * subscription has a future ends_at; otherwise 'free'. Expired subscriptions are
 * lazily flipped to 'expired' so later reads are clean.
 * @param {number} userId
 * @returns {Promise<'free'|'pro'>}
 */
const getEffectivePlan = async (userId) => {
  const sub = await findLatestByUser(userId);
  if (!sub) return "free";
  if (sub.status === "active" || sub.status === "cancelled") {
    if (sub.ends_at && new Date(String(sub.ends_at).replace(" ", "T")) > new Date()) {
      return "pro";
    }
    // Lapsed — mark expired and downgrade the user row so auth responses stay fresh.
    await markExpired(sub.id);
    await setPlan(userId, "free");
  }
  return "free";
};

module.exports = {
  SUBSCRIPTION_DAYS,
  findById,
  findLatestByUser,
  findByReference,
  upsertPending,
  activate,
  markCancelled,
  markExpired,
  getEffectivePlan,
};
