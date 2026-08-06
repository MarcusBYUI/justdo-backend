// Email service (nodemailer).
//
// SMTP is configured via env vars (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS,
// MAIL_FROM). When SMTP_HOST is not set the service stays dormant: senders log a
// warning and resolve without sending, so local dev keeps working without email.
//
// Links in emails are built from APP_URL (e.g. http://localhost:5173 in dev).
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");

let transporter = null;

// The brand logo (dark art on a transparent PNG — matches the site's monochrome
// black/white design). Inlined into every email as a CID attachment so it shows
// up in Gmail/Outlook/etc. without hosting the asset. The backend ships its own
// copy (backend/assets/logo.png) so emails keep the PNG even when the backend is
// deployed standalone without the frontend sources; it falls back to the
// frontend copy in dev, then to text if neither can be found.
const BACKEND_LOGO_PATH = path.join(__dirname, "..", "assets", "logo.png");
const FRONTEND_LOGO_PATH = path.join(__dirname, "..", "..", "frontend", "src", "assets", "logo.png");
const LOGO_PATH = fs.existsSync(BACKEND_LOGO_PATH) ? BACKEND_LOGO_PATH : FRONTEND_LOGO_PATH;
const LOGO_ATTACHMENT = fs.existsSync(LOGO_PATH)
  ? { filename: "logo.png", path: LOGO_PATH, cid: "logo" }
  : null;

/** Escape user-controlled values before interpolating into HTML templates. */
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));

const appUrl = () => process.env.APP_URL || "http://localhost:5173";

const getTransporter = () => {
  if (transporter) return transporter;
  if (!process.env.SMTP_HOST) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
  });
  return transporter;
};

/**
 * Send an email. Resolves `false` (with a console warning) when SMTP isn't
 * configured, so callers can fire-and-forget without try/catch.
 * @param {{ to: string, subject: string, text: string, html?: string }} message
 * @returns {Promise<boolean>}
 */
const sendMail = async ({ to, subject, text, html }) => {
  const t = getTransporter();
  if (!t) {
    console.warn(`[mailer] SMTP_HOST not set — skipping email to ${to}: "${subject}"`);
    return false;
  }
  await t.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER || "JustDo <no-reply@localhost>",
    to,
    subject,
    text,
    html: html || text,
    ...(LOGO_ATTACHMENT ? { attachments: [LOGO_ATTACHMENT] } : {}),
  });
  return true;
};

// ---- Shared email layout ----

// Monochrome layout matching the site's Material-3 black/white design tokens:
// background #fbf9f9, card #ffffff, text #1b1c1c, muted #5d5f5e/#76777b, black
// buttons (site --primary). The dark brand logo sits on a light header strip.
const brandHeader = LOGO_ATTACHMENT
  ? `<img src="cid:logo" alt="JustDo" style="display:block;height:32px;width:auto;max-height:32px;" />`
  : `<span style="color:#000000;font-size:20px;font-weight:800;letter-spacing:.5px;">JustDo</span>`;

const shell = (title, bodyHtml) => `
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body style="margin:0;padding:0;background-color:#fbf9f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#fbf9f9;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(27,28,28,.06);">
            <tr>
              <td style="padding:24px 32px;border-bottom:1px solid #e3e2e2;">
                ${brandHeader}
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#1b1c1c;">${title}</h1>
                <div style="font-size:15px;line-height:1.65;color:#5d5f5e;">${bodyHtml}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;border-top:1px solid #e3e2e2;background-color:#f5f3f3;">
                <p style="margin:0;font-size:12px;line-height:1.5;color:#76777b;">
                  You're receiving this email because of activity on your JustDo account.<br />
                  If you didn't expect this, you can safely ignore it.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
`;

const button = (href, label) => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;">
    <tr>
      <td style="border-radius:8px;background:#000000;">
        <a href="${href}" style="display:inline-block;padding:12px 28px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${label}</a>
      </td>
    </tr>
  </table>
`;

// ---- Specific emails ----

const sendPasswordResetEmail = (to, resetUrl) =>
  sendMail({
    to,
    subject: "Reset your JustDo password",
    text: `We received a request to reset your JustDo password.\n\nOpen this link to choose a new one (valid for 1 hour):\n${resetUrl}\n\nIf you didn't request this, you can safely ignore this email.`,
    html: shell(
      "Reset your password",
      `
        <p>We received a request to reset your JustDo password. Click the button below to choose a new one — the link is valid for <strong>1 hour</strong>.</p>
        ${button(esc(resetUrl), "Reset Password")}
        <p style="font-size:13px;color:#76777b;">If the button doesn't work, copy and paste this link into your browser:<br /><a href="${esc(resetUrl)}" style="color:#000000;">${esc(resetUrl)}</a></p>
        <p>If you didn't request this, you can safely ignore this email — your password won't change.</p>
      `,
    ),
  });

const sendSubscriptionWelcomeEmail = (to, fullName, endsAt) =>
  sendMail({
    to,
    subject: "Welcome to JustDo Pro! 🎉",
    text: `Hi ${fullName},\n\nYour JustDo Pro subscription is active! Your Pro access runs until ${endsAt}.\n\nEnjoy unlimited projects, collaboration and priority support.\n\nManage your subscription anytime at ${appUrl()}/dashboard.`,
    html: shell(
      "Welcome to JustDo Pro!",
      `
        <p>Hi <strong>${esc(fullName)}</strong>,</p>
        <p>Your JustDo Pro subscription is now active. Here's what changed:</p>
        <ul style="margin:0 0 16px;padding-left:20px;">
          <li>Unlimited projects</li>
          <li>Project collaboration with teammates</li>
          <li>Priority support</li>
        </ul>
        <p style="margin:0;">Your Pro access runs until <strong>${esc(endsAt)}</strong>.</p>
        ${button(`${esc(appUrl())}/dashboard`, "Go to my dashboard")}
      `,
    ),
  });

const sendProjectAddedEmail = (to, fullName, projectName, addedByName) =>
  sendMail({
    to,
    subject: `You've been added to ${projectName} on JustDo`,
    text: `Hi ${fullName},\n\n${addedByName} added you to the project "${projectName}" on JustDo.\n\nOpen it here: ${appUrl()}/dashboard`,
    html: shell(
      `You've been added to a project`,
      `
        <p>Hi <strong>${esc(fullName)}</strong>,</p>
        <p><strong>${esc(addedByName)}</strong> added you to the project <strong>"${esc(projectName)}"</strong> on JustDo.</p>
        ${button(`${esc(appUrl())}/dashboard`, "Open project")}
      `,
    ),
  });

const sendSubscriptionEndingSoonEmail = (to, fullName, daysLeft, endsAt) => {
  const dayLabel = daysLeft === 1 ? "1 day" : `${daysLeft} days`;
  const subject =
    daysLeft === 1
      ? "Your JustDo Pro subscription ends tomorrow"
      : `Your JustDo Pro subscription ends in ${dayLabel}`;
  return sendMail({
    to,
    subject,
    text: `Hi ${fullName},\n\nYour JustDo Pro subscription ends in ${dayLabel} (${endsAt}).\n\nAfter that, your account returns to the Free plan (up to 1 project). Renew anytime to keep unlimited projects and Pro features:\n${appUrl()}/dashboard`,    
    html: shell(
      daysLeft === 1 ? "Your Pro access ends tomorrow" : `Your Pro access ends in ${dayLabel}`,
      `
        <p>Hi <strong>${esc(fullName)}</strong>,</p>
        <p>Your JustDo Pro subscription ends in <strong>${esc(dayLabel)}</strong> (${esc(endsAt)}).</p>
        <p>After that date your account returns to the <strong>Free plan</strong> (up to 1 project) — your data stays safe.</p>
        ${button(`${esc(appUrl())}/dashboard`, "Renew Pro now")}
      `,
    ),
  });
};

const sendSubscriptionCancelledEmail = (to, fullName, endsAt) =>
  sendMail({
    to,
    subject: "Your JustDo Pro subscription has been cancelled",
    text: `Hi ${fullName},\n\nWe've cancelled your JustDo Pro subscription as requested — no further charges will be made.\n\nYou keep full Pro access until ${endsAt} (the end of your current billing period). After that, your account automatically returns to the Free plan (up to 1 project).\n\nYou can resubscribe anytime at ${appUrl()}/dashboard.`,
    html: shell(
      "Subscription cancelled",
      `
        <p>Hi <strong>${esc(fullName)}</strong>,</p>
        <p>We've cancelled your JustDo Pro subscription as requested — <strong>no further charges will be made</strong>.</p>
        <p>You keep full Pro access until <strong>${esc(endsAt)}</strong> (the end of your current billing period). After that, your account automatically returns to the <strong>Free plan</strong> (up to 1 project).</p>
        <p>Changed your mind? You can resubscribe anytime.</p>
        ${button(`${esc(appUrl())}/dashboard`, "Go to dashboard")}
      `,
    ),
  });

const sendProjectInviteEmail = (to, projectName, addedByName) =>
  sendMail({
    to,
    subject: `${addedByName} invited you to ${projectName} on JustDo`,
    text: `Hi,\n\n${addedByName} invited you to collaborate on "${projectName}" with JustDo.\n\nCreate your free account (or sign in) with ${to} to get instant access:\n${appUrl()}/signup`,
    html: shell(
      `You're invited to collaborate`,
      `
        <p><strong>${esc(addedByName)}</strong> invited you to collaborate on the project <strong>"${esc(projectName)}"</strong> with JustDo.</p>
        <p>Create your free account (or sign in) with <strong>${esc(to)}</strong> — you'll get instant access to the project.</p>
        ${button(`${esc(appUrl())}/signup`, "Accept invitation")}
        <p style="font-size:13px;color:#76777b;">Already have an account? <a href="${esc(appUrl())}/signin" style="color:#000000;">Sign in here</a>.</p>
      `,
    ),
  });

module.exports = {
  appUrl,
  sendMail,
  sendPasswordResetEmail,
  sendSubscriptionWelcomeEmail,
  sendSubscriptionEndingSoonEmail,
  sendSubscriptionCancelledEmail,
  sendProjectAddedEmail,
  sendProjectInviteEmail,
};
