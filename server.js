require("dotenv").config();

const express = require("express");
const cors = require("cors");
const passport = require("./middleware/passport");

const Routes = require("./routes");

const app = express();
const PORT = process.env.PORT || 3001;

// Core middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());
app.use(passport.initialize());

// Health check
app.get("/", (req, res) => res.send("ok"));

// All feature routes + 404 fallback + central error handler
app.use("/", Routes);

app.listen(PORT, () => {
  console.log(`JustDo backend running on port ${PORT}`);
});
