const router = require("express").Router();

const taskController = require("../controllers/task");
const isAuth = require("../middleware/isAuth");

// Tasks
router.put("/:id", isAuth, taskController.update);
router.delete("/:id", isAuth, taskController.remove);

// Subtasks
router.get("/:id/subtask", isAuth, taskController.listSubtasks);
router.post("/:id/subtask", isAuth, taskController.addSubtask);
router.put("/:id/subtask/:subtaskId", isAuth, taskController.updateSubtask);
router.delete("/:id/subtask/:subtaskId", isAuth, taskController.removeSubtask);

// Comments
router.get("/:id/comment", isAuth, taskController.listComments);
router.post("/:id/comment", isAuth, taskController.addComment);

module.exports = router;
