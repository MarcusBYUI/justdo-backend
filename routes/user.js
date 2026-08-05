const router = require("express").Router();

const userController = require("../controllers/user");

router.get("/", userController.list);
router.get("/:id", userController.get);
router.post("/", userController.create);
router.put("/:id", userController.update);
router.delete("/:id", userController.remove);

module.exports = router;
