const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Joi = require("joi");
const createError = require("http-errors");

const { findByEmail, createUser } = require("../model/user");

const TOKEN_EXPIRY = "2h";

const signToken = (user) =>
  jwt.sign({ id: user.id, email: user.email }, process.env.JWT_SECRET, {
    expiresIn: TOKEN_EXPIRY,
  });

const publicUser = (user) => ({
  id: user.id,
  full_name: user.full_name,
  email: user.email,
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
 * POST /auth/register — creates the account and auto-logs-in (returns a JWT).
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
    const token = signToken(user);

    res.status(201).json({ token, user: publicUser(user) });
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
    res.status(200).json({ token, user: publicUser(user) });
  } catch (error) {
    if (error.isJoi) {
      return next(createError(422, error.message));
    }
    next(createError(500, error.message));
  }
};

module.exports = { register, login };
