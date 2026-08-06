const router = require("express").Router();
const createError = require("http-errors");

// Feature routers — mount one per domain here
const authRoute = require("./auth");
const userRoute = require("./user");
const projectRoute = require("./project");
const taskRoute = require("./task");
const subscriptionRoute = require("./subscription");

router.use("/auth", authRoute);
router.use("/user", userRoute);
router.use("/project", projectRoute);
router.use("/task", taskRoute);
router.use("/subscription", subscriptionRoute);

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
