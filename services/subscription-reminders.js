// End-of-period subscription reminder emails.
//
// For every ACTIVE subscription with a future ends_at it sends (at most) three
// reminders — "3 days left", "2 days left", "1 day left" — using the
// reminder_3d/2d/1d_sent columns to guarantee each is sent exactly once, even
// if the scheduler restarts or overlaps. Runs shortly after boot and then every
// 6 hours. Covers subscriptions that were renewed mid-period (ends_at already
// extended), because reminders are computed from the actual ends_at.
const subscriptionModel = require("../model/subscription");
const { sendSubscriptionEndingSoonEmail } = require("./mailer");

const DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // every 6 hours
const INITIAL_DELAY_MS = 15 * 1000; // shortly after boot

const formatEnds = (value) =>
  new Date(String(value).replace(" ", "T")).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

/** @returns {Promise<number>} how many reminders were sent (attempted) */
const runSubscriptionReminders = async () => {
  const due = await subscriptionModel.findActiveForReminders();
  const now = Date.now();
  let sent = 0;

  for (const sub of due) {
    const endsMs = new Date(String(sub.ends_at).replace(" ", "T")).getTime();
    if (Number.isNaN(endsMs) || endsMs <= now) continue;

    const daysLeft = Math.ceil((endsMs - now) / DAY_MS);
    const endsLabel = formatEnds(sub.ends_at);
    let daysToEmail = null;
    let flags = {};

    if (daysLeft <= 1 && !sub.reminder_1d_sent) {
      daysToEmail = 1;
      flags = { d1: true, d2: true, d3: true }; // earlier windows already passed
    } else if (daysLeft <= 2 && !sub.reminder_2d_sent) {
      daysToEmail = 2;
      flags = { d2: true, d3: true };
    } else if (daysLeft <= 3 && !sub.reminder_3d_sent) {
      daysToEmail = 3;
      flags = { d3: true };
    }

    if (!daysToEmail) continue;

    try {
      const ok = await sendSubscriptionEndingSoonEmail(sub.email, sub.full_name, daysToEmail, endsLabel);
      if (ok) sent += 1;
      // Mark the window(s) sent. When SMTP isn't configured sendMail resolves
      // false (no email, flag still set — nothing to retry). When the send
      // THROWS (SMTP outage, hard bounce) the flag is left unset on purpose so
      // the next run retries — the sub ends within 3 days, so it self-limits.
      await subscriptionModel.setReminderFlags(sub.id, flags);
    } catch (error) {
      console.error(`[reminders] failed for sub ${sub.id}:`, error.message);
    }
  }

  return sent;
};

/** Idempotent start — safe to call once from server.js. */
let started = false;
const startSubscriptionReminderScheduler = async () => {
  if (started) return;
  started = true;
  // Self-heal: a DB created from an older dump may lack the reminder columns.
  // Ensure them before the first query so the scheduler never dies with
  // "Unknown column 's.reminder_3d_sent'".
  try {
    const added = await subscriptionModel.ensureReminderColumns();
    if (added.length) {
      console.log(`[reminders] added missing subscription columns: ${added.join(", ")}`);
    }
  } catch (error) {
    console.error("[reminders] reminder column check failed:", error.message);
  }
  setTimeout(() => {
    runSubscriptionReminders().catch((error) =>
      console.error("[reminders] initial run failed:", error.message)
    );
  }, INITIAL_DELAY_MS);
  setInterval(() => {
    runSubscriptionReminders().catch((error) =>
      console.error("[reminders] scheduled run failed:", error.message)
    );
  }, CHECK_INTERVAL_MS);
  console.log(
    `[reminders] subscription end-of-period emails scheduled (every ${CHECK_INTERVAL_MS / 36e5}h)`
  );
};

module.exports = { runSubscriptionReminders, startSubscriptionReminderScheduler };
