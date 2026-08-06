const Joi = require("joi");
const createError = require("http-errors");

const subscriptionModel = require("../model/subscription");
const { findById, setPlan, toPublicUser } = require("../model/user");
const { PRO_PRICE_NGN, FREE_PROJECT_LIMIT } = require("../config/plans");
const {
  sendSubscriptionWelcomeEmail,
  sendSubscriptionCancelledEmail,
} = require("../services/mailer");

// ---- Paystack ----
const PAYSTACK_BASE = "https://api.paystack.co";

const paystackAuthHeaders = () => {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) {
    throw createError(500, "Payment provider is not configured");
  }
  return {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
};

/** Call the Paystack REST API (server-to-server). */
const paystackRequest = async (path, options = {}) => {
  let response;
  try {
    response = await fetch(`${PAYSTACK_BASE}${path}`, {
      method: options.method || "GET",
      headers: paystackAuthHeaders(),
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (error) {
    throw createError(502, "Payment provider is unreachable");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.status === false) {
    // 5xx = provider/transport trouble; 4xx = provider rejected the request.
    throw createError(response.status >= 500 ? 502 : 400, data.message || "Payment provider request failed");
  }
  return data.data || data;
};

// ---- Validation ----
const referenceSchema = Joi.object({ reference: Joi.string().trim().min(5).max(100).required() });

// ---- Helpers ----
const serializeSubscription = (sub) => ({
  id: sub.id,
  plan: sub.plan,
  status: sub.status,
  amount: sub.amount_ngn,
  paystackReference: sub.paystack_reference,
  startedAt: sub.started_at,
  endsAt: sub.ends_at,
});

const planConfig = () => ({
  price: { proMonthly: PRO_PRICE_NGN, currency: "NGN" },
  freeProjectLimit: FREE_PROJECT_LIMIT,
});

// GET /subscription — current plan + subscription state
const getSubscription = async (req, res, next) => {
  try {
    const sub = await subscriptionModel.findLatestByUser(req.user.id);
    const plan = await subscriptionModel.getEffectivePlan(req.user.id);

    res.status(200).json({
      plan,
      subscription: plan === "pro" ? serializeSubscription(sub) : null,
      config: planConfig(),
    });
  } catch (error) {
    next(createError(500, error.message));
  }
};

// POST /subscription/initialize — create a Paystack transaction for the inline popup.
// Body: {} — returns the public key, email, amount (kobo) and reference for the client.
const initialize = async (req, res, next) => {
  try {
    const reference = `JD-${req.user.id}-${Date.now()}`;
    const amount = PRO_PRICE_NGN * 100; // Paystack amounts are in kobo

    const body = {
      email: req.user.email,
      amount,
      currency: "NGN",
      reference,
      metadata: { user_id: req.user.id },
    };
    // Hosted-checkout fallback: when the inline popup script can't load, the
    // client redirects to authorization_url; Paystack sends the user back to
    // /dashboard (?trxref=...&reference=...) where the dashboard opens the
    // Billing tab and verifies the payment.
    if (req.headers.origin) {
      body.callback_url = `${req.headers.origin}/dashboard`;
    }

    const data = await paystackRequest("/transaction/initialize", {
      method: "POST",
      body,
    });

    await subscriptionModel.upsertPending(req.user.id, reference, PRO_PRICE_NGN);

    res.status(200).json({
      public_key: process.env.PAYSTACK_PUBLIC_KEY,
      email: req.user.email,
      amount,
      reference,
      authorization_url: data.authorization_url,
    });
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// POST /subscription/verify — confirm a payment with Paystack and activate the plan.
// Body: { reference }
const verify = async (req, res, next) => {
  try {
    const { reference } = await referenceSchema.validateAsync(req.body);

    const data = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
    if (data.status !== "success") {
      return next(createError(402, "Payment was not successful"));
    }
    if (Number(data.amount) < PRO_PRICE_NGN * 100) {
      return next(createError(402, "Payment amount does not match the Pro plan"));
    }
    // Bind the payment to the requesting user — the reference was minted for this
    // user by /initialize, so a mismatch means the reference is being reused.
    if (data.metadata && data.metadata.user_id && Number(data.metadata.user_id) !== req.user.id) {
      return next(createError(403, "Payment reference does not belong to this account"));
    }

    // Idempotent — if this reference already activated a subscription, just return it.
    const existing = await subscriptionModel.findByReference(reference);
    if (existing && existing.status === "active") {
      const user = await findById(existing.user_id);
      return res.status(200).json({ subscription: serializeSubscription(existing), user: toPublicUser(user) });
    }

    // Extend from the current period end when renewing mid-period.
    const current = await subscriptionModel.findLatestByUser(req.user.id);
    const currentEnds =
      current &&
      (current.status === "active" || current.status === "cancelled") &&
      current.ends_at &&
      new Date(String(current.ends_at).replace(" ", "T")) > new Date()
        ? current.ends_at
        : null;

    const subId = await subscriptionModel.upsertPending(req.user.id, reference, PRO_PRICE_NGN);
    await subscriptionModel.activate(subId, currentEnds);
    await setPlan(req.user.id, "pro");

    const sub = await subscriptionModel.findById(subId);
    const user = await findById(req.user.id);

    // Fire-and-forget welcome email so SMTP latency never blocks the response.
    const endsLabel = sub.ends_at
      ? new Date(String(sub.ends_at).replace(" ", "T")).toLocaleDateString(undefined, {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : "30 days";
    sendSubscriptionWelcomeEmail(user.email, user.full_name, endsLabel).catch((error) =>
      console.error("[mailer] subscription welcome send failed:", error.message)
    );

    res.status(200).json({ subscription: serializeSubscription(sub), user: toPublicUser(user) });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// POST /subscription/cancel — cancel at the end of the current period (access kept until ends_at).
const cancel = async (req, res, next) => {
  try {
    const sub = await subscriptionModel.findLatestByUser(req.user.id);
    if (!sub || sub.status !== "active") {
      return next(createError(409, "No active subscription to cancel"));
    }
    await subscriptionModel.markCancelled(sub.id);
    const updated = await subscriptionModel.findById(sub.id);

    // Acknowledge the cancellation and clarify that Pro lasts until the end of
    // the billing period, then the account returns to Free (fire-and-forget).
    const endsLabel = updated.ends_at
      ? new Date(String(updated.ends_at).replace(" ", "T")).toLocaleDateString(undefined, {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : "the end of the billing period";
    sendSubscriptionCancelledEmail(req.user.email, req.user.full_name, endsLabel).catch((error) =>
      console.error("[mailer] cancellation acknowledgement send failed:", error.message)
    );

    res.status(200).json({ subscription: serializeSubscription(updated) });
  } catch (error) {
    next(createError(500, error.message));
  }
};

module.exports = { getSubscription, initialize, verify, cancel };
