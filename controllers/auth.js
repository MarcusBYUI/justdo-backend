const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Joi = require("joi");
const createError = require("http-errors");

const {
  findByEmail,
  createUser,
  toPublicUser,
  createPasswordReset,
  findPasswordResetByToken,
  deletePasswordResetsByUser,
  updatePassword,
} = require("../model/user");
const projectModel = require("../model/project");
const { appUrl, sendPasswordResetEmail } = require("../services/mailer");

const TOKEN_EXPIRY = "2h";
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const signToken = (user) =>
  jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, {
    expiresIn: TOKEN_EXPIRY,
  });

// ---- Request validation schemas (declared inside the controller module) ----

const registerSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().trim().lowercase().email().required(),
  password: Joi.string().min(5).max(128).required(),
});

const loginSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
  password: Joi.string().required(),
});

/**
 * POST /auth/register — creates the account, auto-logs-in (returns a JWT), and
 * grants any project invites previously sent to that email.
 * Body: { fullName, email, password }
 */
const register = async (req, res, next) => {
  try {
    const { fullName, email, password } = await registerSchema.validateAsync(req.body);

    const existing = await findByEmail(email);
    if (existing) {
      return next(createError(409, "Email already in use"));
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await createUser(fullName, email, hashed);

    // Auto-grant pending project invites: if someone added this email to a
    // project before the account existed, make the new user a member now.
    const invites = await projectModel.findInvitesByEmail(email);
    for (const invite of invites) {
      const existingMember = await projectModel.findMember(invite.project_id, user.id);
      if (!existingMember) {
        await projectModel.addMember(invite.project_id, user.id, invite.invited_by);
      }
    }
    if (invites.length) {
      await projectModel.deleteInvitesByEmail(email);
    }

    const token = signToken(user);

    res.status(201).json({ token, user: toPublicUser(user) });
  } catch (error) {
    if (error.isJoi) {
      return next(createError(422, error.message));
    }
    if (error.code === "ER_DUP_ENTRY") {
      return next(createError(409, "Email already in use"));
    }
    next(createError(500, error.message));
  }
};

const forgotPasswordSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
});

const resetPasswordSchema = Joi.object({
  token: Joi.string().trim().min(10).max(200).required(),
  password: Joi.string().min(5).max(128).required(),
});

/**
 * POST /auth/forgot-password — email a one-time reset link.
 * Body: { email }
 * Always responds 200 (whether or not the email exists) to avoid leaking
 * which accounts are registered. The link expires after 1 hour.
 */
const forgotPassword = async (req, res, next) => {
  try {
    const { email } = await forgotPasswordSchema.validateAsync(req.body);

    const user = await findByEmail(email);
    if (user) {
      const token = crypto.randomBytes(32).toString("hex");
      await createPasswordReset(user.id, hashToken(token), new Date(Date.now() + RESET_TOKEN_TTL_MS));
      const resetUrl = `${appUrl()}/reset-password?token=${token}`;
      // Fire-and-forget so SMTP latency never blocks the response.
      sendPasswordResetEmail(user.email, resetUrl).catch((error) =>
        console.error("[mailer] forgot-password send failed:", error.message)
      );
    }

    res.status(200).json({
      message: "If an account exists for that email, a password reset link has been sent.",
    });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(createError(500, error.message));
  }
};

/**
 * POST /auth/reset-password — set a new password with a reset token.
 * Body: { token, password }
 */
const resetPassword = async (req, res, next) => {
  try {
    const { token, password } = await resetPasswordSchema.validateAsync(req.body);

    const reset = await findPasswordResetByToken(hashToken(token));
    if (!reset) {
      return next(createError(400, "Invalid or expired reset link"));
    }
    if (new Date(String(reset.expires_at).replace(" ", "T")) < new Date()) {
      return next(createError(400, "Invalid or expired reset link"));
    }

    const hashed = await bcrypt.hash(password, 10);
    await updatePassword(reset.user_id, hashed);
    // Invalidate every outstanding reset token for the user.
    await deletePasswordResetsByUser(reset.user_id);

    res.status(200).json({ message: "Password updated. You can now sign in." });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(createError(500, error.message));
  }
};

/**
 * POST /auth/login — verifies credentials and returns a JWT (2h expiry).
 * Body: { email, password }
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = await loginSchema.validateAsync(req.body);

    const user = await findByEmail(email);
    if (!user) {
      return next(createError(401, "Invalid email or password"));
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return next(createError(401, "Invalid email or password"));
    }

    const token = signToken(user);
    res.status(200).json({ token, user: toPublicUser(user) });
  } catch (error) {
    if (error.isJoi) {
      return next(createError(422, error.message));
    }
    next(createError(500, error.message));
  }
};

module.exports = { register, login, forgotPassword, resetPassword };
