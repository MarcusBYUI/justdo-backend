const { dbp } = require("../db/connect");

/**
 * Parameterized query helper.
 * Always use `?` placeholders — never interpolate raw input.
 *
 * @param {string} statement SQL with `?` placeholders
 * @param {Array} values values bound to the placeholders
 * @returns {Promise<Array>} rows
 */
const query = (statement, values = []) =>
  new Promise((resolve, reject) => {
    dbp
      .query({ sql: statement, values })
      .then(([rows]) => resolve(rows))
      .catch((err) => reject(new Error(err)));
  });

module.exports = { query };
