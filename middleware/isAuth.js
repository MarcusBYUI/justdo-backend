const passport = require("./passport");

// Requires a valid JWT — attaches the user to req.user.
// Custom failure handler keeps the 401 response in the same { error } shape as the rest of the API.
const isAuth = (req, res, next) =>
  passport.authenticate("jwt", { session: false }, (err, user) => {
    if (err) return next(err);
    if (!user) {
      return res
        .status(401)
        .json({ error: { status: 401, message: "Unauthorized" } });
    }
    req.user = user;
    return next();
  })(req, res, next);

module.exports = isAuth;
