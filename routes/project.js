const router = require("express").Router();

const projectController = require("../controllers/project");
const taskController = require("../controllers/task");
const isAuth = require("../middleware/isAuth");

// Projects
router.get("/", isAuth, projectController.list);
router.post("/", isAuth, projectController.create);
router.get("/:id", isAuth, projectController.get);
router.put("/:id", isAuth, projectController.update);
router.delete("/:id", isAuth, projectController.remove);

// Tasks nested under a project
router.post("/:id/task", isAuth, taskController.create);

// Members
router.post("/:id/member", isAuth, projectController.addMember);
router.get("/:id/member", isAuth, projectController.listMembers);
router.delete("/:id/member/:userId", isAuth, projectController.removeMember);

// Steps (columns)
router.post("/:id/step", isAuth, projectController.addStep);
router.put("/:id/step/:stepId", isAuth, projectController.renameStep);
router.delete("/:id/step/:stepId", isAuth, projectController.removeStep);

module.exports = router;
