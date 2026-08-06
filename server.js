require("dotenv").config();

const express = require("express");
const cors = require("cors");
const passport = require("./middleware/passport");

const Routes = require("./routes");
const { startSubscriptionReminderScheduler } = require("./services/subscription-reminders");

const app = express();
const PORT = process.env.PORT || 3001;

// Core middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// CORS: allow the frontend origin(s) in APP_URL (comma-separated if several).
// Falls back to the Vite dev server origin for local development.
const allowedOrigins = (process.env.APP_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(passport.initialize());

// Health check
app.get("/", (req, res) => res.send("ok"));

// All feature routes + 404 fallback + central error handler
app.use("/", Routes);

app.listen(PORT, () => {
  console.log(`JustDo backend running on port ${PORT}`);
  // Emails subscribers 3/2/1 days before their Pro period ends.
  startSubscriptionReminderScheduler();
});
