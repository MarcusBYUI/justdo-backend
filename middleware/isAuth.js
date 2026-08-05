const passport = require("./passport");

// Requires a valid JWT — attaches the user to req.user
const isAuth = passport.authenticate("jwt", { session: false });

module.exports = isAuth;
