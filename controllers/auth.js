const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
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

/**
 * POST /auth/register — creates the account and auto-logs-in (returns a JWT).
 * Body: { fullName, email, password }
 */
const register = async (req, res, next) => {
  try {
    const { fullName, email, password } = req.body;

    if (!fullName || !email || !password) {
      return next(createError(422, "fullName, email and password are required"));
    }

    const existing = await findByEmail(email);
    if (existing) {
      return next(createError(409, "Email already in use"));
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await createUser(fullName, email, hashed);
    const token = signToken(user);

    res.status(201).json({ token, user: publicUser(user) });
  } catch (error) {
    next(createError(500, error.message));
  }
};

/**
 * POST /auth/login — verifies credentials and returns a JWT (2h expiry).
 * Body: { email, password }
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return next(createError(422, "email and password are required"));
    }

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
    next(createError(500, error.message));
  }
};

module.exports = { register, login };
