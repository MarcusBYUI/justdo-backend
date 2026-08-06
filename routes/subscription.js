const router = require("express").Router();

const subscriptionController = require("../controllers/subscription");
const isAuth = require("../middleware/isAuth");

router.get("/", isAuth, subscriptionController.getSubscription);
router.post("/initialize", isAuth, subscriptionController.initialize);
router.post("/verify", isAuth, subscriptionController.verify);
router.post("/cancel", isAuth, subscriptionController.cancel);

module.exports = router;
