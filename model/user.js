const { query } = require("./query");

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
 * Find a user by id (safe projection — no password).
 * @param {number} id
 * @returns {Promise<object|null>}
 */
const findById = (id) =>
  query(
    "SELECT id, full_name, email, created_at FROM users WHERE id = ? LIMIT 1",
    [id]
  ).then((rows) => rows[0] || null);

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

module.exports = { findByEmail, findById, createUser };
