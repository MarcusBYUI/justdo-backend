const passport = require("passport");
const { Strategy: JwtStrategy, ExtractJwt } = require("passport-jwt");

const { findByIdAuth } = require("../model/user");

if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET is not set — add it to backend/.env");
}

const opts = {
  jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
  secretOrKey: process.env.JWT_SECRET,
};

passport.use(
  new JwtStrategy(opts, async (jwtPayload, done) => {
    try {
      if (!jwtPayload?.id) return done(null, false);
      const user = await findByIdAuth(jwtPayload.id);
      if (!user) return done(null, false);
      return done(null, user);
    } catch (error) {
      return done(error, false);
    }
  })
);

module.exports = passport;
