const router = require("express").Router();

const userController = require("../controllers/user");
const isAuth = require("../middleware/isAuth");

router.get("/", isAuth, userController.list);
router.get("/:id", isAuth, userController.get);
router.post("/", isAuth, userController.create);
router.put("/:id", isAuth, userController.update);
router.delete("/:id", isAuth, userController.remove);

module.exports = router;
