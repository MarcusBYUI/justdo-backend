const router = require("express").Router();

const userController = require("../controllers/user");
const isAuth = require("../middleware/isAuth");

router.get("/", isAuth, userController.list);

// Self-service endpoints (settings page) — must stay before the "/:id" routes
// so "me" is not captured as an id parameter (applies to GET, PUT, etc.).
router.put("/me/password", isAuth, userController.changePassword);
router.put("/me", isAuth, userController.updateMe);

router.get("/:id", isAuth, userController.get);
router.post("/", isAuth, userController.create);
router.put("/:id", isAuth, userController.update);
router.delete("/:id", isAuth, userController.remove);

module.exports = router;
