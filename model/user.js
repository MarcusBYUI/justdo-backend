const { query } = require("./query");

/**
 * Map a raw user row to its public shape (no password).
 * Includes the avatar as a data URL (`data:<mime>;base64,...`) when one is stored.
 * @param {object} user raw row from the users table
 * @returns {{ id: number, full_name: string, email: string, avatar: string|null }}
 */
const toPublicUser = (user) => ({
  id: user.id,
  full_name: user.full_name,
  email: user.email,
  plan: user.plan || "free",
  avatar:
    user.avatar && user.avatar_mime
      ? `data:${user.avatar_mime};base64,${Buffer.from(user.avatar).toString("base64")}`
      : null,
});

/**
 * Find a user by email (includes password hash for login verification).
 * @param {string} email
 * @returns {Promise<object|null>}
 */
const findByEmail = (email) =>
  query("SELECT * FROM users WHERE email = ? LIMIT 1", [email]).then(
    (rows) => rows[0] || null
  );

/**
 * Find a user by id (safe projection — no password, includes avatar).
 * @param {number} id
 * @returns {Promise<object|null>}
 */
const findById = (id) =>
  query(
    "SELECT id, full_name, email, plan, avatar, avatar_mime, created_at FROM users WHERE id = ? LIMIT 1",
    [id]
  ).then((rows) => rows[0] || null);

/**
 * Lean projection for JWT auth lookups (passport). Deliberately excludes the
 * password AND the avatar blob so every authenticated request doesn't drag
 * the image bytes out of the DB.
 * @param {number} id
 * @returns {Promise<object|null>}
 */
const findByIdAuth = (id) =>
  query(
    "SELECT id, full_name, email, plan FROM users WHERE id = ? LIMIT 1",
    [id]
  ).then((rows) => rows[0] || null);

/**
 * Find a user by id including the password hash (for password verification).
 * @param {number} id
 * @returns {Promise<object|null>}
 */
const findByIdWithPassword = (id) =>
  query("SELECT * FROM users WHERE id = ? LIMIT 1", [id]).then(
    (rows) => rows[0] || null
  );

/**
 * Insert a new user. Expects an already-hashed password.
 * @param {string} fullName
 * @param {string} email
 * @param {string} password hashed password
 * @returns {Promise<object>} the created user (id, full_name, email)
 */
const createUser = (fullName, email, password) =>
  query(
    "INSERT INTO users (full_name, email, password) VALUES (?, ?, ?)",
    [fullName, email, password]
  ).then((result) => ({
    id: result.insertId,
    full_name: fullName,
    email,
  }));

/**
 * Update a user's profile fields. Only keys present (not undefined) are updated.
 * `avatar` is special: pass the raw BLOB buffer + MIME, or null to clear it.
 * @param {number} id
 * @param {{ fullName?: string, email?: string, avatar?: Buffer|null, avatarMime?: string|null }} fields
 * @returns {Promise<object|null>} the updated public-ish row (safe projection)
 */
const updateProfile = (id, { fullName, email, avatar, avatarMime }) => {
  const sets = [];
  const values = [];
  if (fullName !== undefined) {
    sets.push("full_name = ?");
    values.push(fullName);
  }
  if (email !== undefined) {
    sets.push("email = ?");
    values.push(email);
  }
  if (avatar !== undefined) {
    sets.push("avatar = ?", "avatar_mime = ?");
    values.push(avatar, avatarMime);
  }
  if (sets.length === 0) return findById(id);
  values.push(id);
  return query(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, values).then(
    () => findById(id)
  );
};

/**
 * Update a user's password hash.
 * @param {number} id
 * @param {string} password already-hashed password
 * @returns {Promise<object>} the raw UPDATE result
 */
const updatePassword = (id, password) =>
  query("UPDATE users SET password = ? WHERE id = ?", [password, id]);

/**
 * Set a user's plan ('free' | 'pro').
 * @param {number} id
 * @param {string} plan
 */
const setPlan = (id, plan) => query("UPDATE users SET plan = ? WHERE id = ?", [plan, id]);

// ---- Password reset tokens ----

/**
 * Store a password reset token (stored hashed — the plain token only ever
 * exists in the email link).
 * @param {number} userId
 * @param {string} tokenHash sha256 hex of the plain token
 * @param {Date|string} expiresAt when the token stops being valid
 */
const createPasswordReset = (userId, tokenHash, expiresAt) =>
  query(
    "INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
    [userId, tokenHash, expiresAt]
  );

/**
 * Find a password reset row by its hashed token.
 * @param {string} tokenHash
 * @returns {Promise<object|null>}
 */
const findPasswordResetByToken = (tokenHash) =>
  query("SELECT * FROM password_resets WHERE token_hash = ? LIMIT 1", [tokenHash]).then(
    (rows) => rows[0] || null
  );

/**
 * Delete all password reset tokens for a user (used after a successful reset
 * so old links stop working).
 * @param {number} userId
 */
const deletePasswordResetsByUser = (userId) =>
  query("DELETE FROM password_resets WHERE user_id = ?", [userId]);

module.exports = {
  toPublicUser,
  findByEmail,
  findById,
  findByIdAuth,
  findByIdWithPassword,
  createUser,
  updateProfile,
  updatePassword,
  setPlan,
  createPasswordReset,
  findPasswordResetByToken,
  deletePasswordResetsByUser,
};
