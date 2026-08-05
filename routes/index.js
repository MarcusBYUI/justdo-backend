const router = require("express").Router();
const createError = require("http-errors");

// Feature routers — mount one per domain here
const authRoute = require("./auth");
const userRoute = require("./user");

router.use("/auth", authRoute);
router.use("/user", userRoute);

// 404 fallback for unmatched routes
router.use((req, res, next) => next(createError.NotFound("Not Found")));

// Central error handler — must stay LAST
router.use((err, req, res, next) => {
  res.status(err.status || 500);
  if (!res.headersSent) {
    res.send({
      error: {
        status: err.status || 500,
        message: err.message,
      },
    });
  }
});

module.exports = router;
