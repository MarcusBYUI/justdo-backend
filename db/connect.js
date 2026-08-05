require("dotenv").config();

const mysql = require("mysql2");

// Callback pool (db) + promise pool (dbp) sharing the same config
const db = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  port: process.env.DB_PORT || 3306,
  connectionLimit: 10,
  waitForConnections: true,
  queueLimit: 0,
  // Return DATE/DATETIME columns as plain strings (YYYY-MM-DD) instead of JS Dates,
  // avoiding timezone shifts when reading due_date back from the DB.
  dateStrings: true,
});

const dbp = db.promise();

module.exports = { db, dbp };
