const { query } = require("./query");
const { SUBSCRIPTION_DAYS } = require("../config/plans");
const { setPlan } = require("./user");

const REMINDER_COLUMN_DEFS = {
  reminder_3d_sent: "TINYINT(1) NOT NULL DEFAULT 0",
  reminder_2d_sent: "TINYINT(1) NOT NULL DEFAULT 0",
  reminder_1d_sent: "TINYINT(1) NOT NULL DEFAULT 0",
};

/**
 * Make sure the end-of-period reminder columns exist on subscriptions.
 * Idempotent — checks information_schema and ALTERs only what's missing, so a
 * database created from an older dump (or a partially applied migration) heals
 * itself instead of crashing the reminder scheduler with "Unknown column".
 * @returns {Promise<string[]>} the columns that were added (empty if none)
 */
const ensureReminderColumns = async () => {
  const rows = await query(
    "SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'subscriptions' AND COLUMN_NAME IN ('reminder_3d_sent', 'reminder_2d_sent', 'reminder_1d_sent')"
  );
  const have = new Set(rows.map((r) => r.COLUMN_NAME));
  const missing = Object.keys(REMINDER_COLUMN_DEFS).filter((c) => !have.has(c));
  for (const col of missing) {
    await query(`ALTER TABLE subscriptions ADD COLUMN ${col} ${REMINDER_COLUMN_DEFS[col]}`);
  }
  return missing;
};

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
 * Reminder flags are reset so a fresh period gets its own 3/2/1-day emails.
 */
const activate = async (id, baseEndsAt = null) => {
  // This UPDATE references the reminder_* columns — make sure they exist first,
  // so a DB restored from an older dump can't fail on subscription activation
  // with "Unknown column". Idempotent: no-op when the columns are already there.
  await ensureReminderColumns();
  return baseEndsAt
    ? query(
        "UPDATE subscriptions SET status = 'active', started_at = NOW(), ends_at = DATE_ADD(?, INTERVAL ? DAY), reminder_3d_sent = 0, reminder_2d_sent = 0, reminder_1d_sent = 0 WHERE id = ?",
        [baseEndsAt, SUBSCRIPTION_DAYS, id]
      )
    : query(
        "UPDATE subscriptions SET status = 'active', started_at = NOW(), ends_at = DATE_ADD(NOW(), INTERVAL ? DAY), reminder_3d_sent = 0, reminder_2d_sent = 0, reminder_1d_sent = 0 WHERE id = ?",
        [SUBSCRIPTION_DAYS, id]
      );
};

const markCancelled = (id) =>
  query("UPDATE subscriptions SET status = 'cancelled' WHERE id = ?", [id]);

const markExpired = (id) =>
  query("UPDATE subscriptions SET status = 'expired' WHERE id = ?", [id]);

/**
 * Active subscriptions with a future ends_at that still have a reminder due
 * (joined with the owner's email/name so the scheduler can email them).
 * Only the LATEST active row per user is considered — a mid-period renewal
 * creates a newer row, so the superseded period must never fire stale
 * end-of-period reminders.
 * @returns {Promise<Array>}
 */
const findActiveForReminders = () =>
  query(
    `SELECT s.id, s.ends_at, s.reminder_3d_sent, s.reminder_2d_sent, s.reminder_1d_sent,
            u.email, u.full_name
     FROM subscriptions s
     JOIN users u ON u.id = s.user_id
     WHERE s.status = 'active'
       AND s.id = (
         SELECT MAX(id) FROM subscriptions
         WHERE user_id = s.user_id AND status = 'active'
       )
       AND s.ends_at > NOW()
       AND (s.reminder_3d_sent = 0 OR s.reminder_2d_sent = 0 OR s.reminder_1d_sent = 0)`
  );

/**
 * Mark which end-of-period reminder emails were sent for a subscription.
 * @param {number} id
 * @param {{ d1?: boolean, d2?: boolean, d3?: boolean }} flags which reminders were sent
 */
const setReminderFlags = (id, { d1, d2, d3 }) => {
  const sets = [];
  if (d1) sets.push("reminder_1d_sent = 1");
  if (d2) sets.push("reminder_2d_sent = 1");
  if (d3) sets.push("reminder_3d_sent = 1");
  if (!sets.length) return Promise.resolve();
  return query(`UPDATE subscriptions SET ${sets.join(", ")} WHERE id = ?`, [id]);
};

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
  ensureReminderColumns,
  findById,
  findLatestByUser,
  findByReference,
  upsertPending,
  activate,
  markCancelled,
  markExpired,
  getEffectivePlan,
  findActiveForReminders,
  setReminderFlags,
};
