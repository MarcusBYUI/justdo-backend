const Joi = require("joi");
const createError = require("http-errors");

const projectModel = require("../model/project");
const taskModel = require("../model/task");

// ---- Request validation schemas ----

const createTaskSchema = Joi.object({
  title: Joi.string().trim().min(1).max(255).required(),
  description: Joi.string().trim().max(2000).allow("", null).optional(),
  stepId: Joi.number().integer().allow(null).optional(),
  priority: Joi.string().valid("low", "medium", "high").optional(),
  dueDate: Joi.date().iso().allow(null).optional(),
  link: Joi.string().trim().max(500).allow("", null).optional(),
  assigneeId: Joi.number().integer().allow(null).optional(),
});

const updateTaskSchema = Joi.object({
  title: Joi.string().trim().min(1).max(255).optional(),
  description: Joi.string().trim().max(2000).allow("", null).optional(),
  stepId: Joi.number().integer().allow(null).optional(),
  priority: Joi.string().valid("low", "medium", "high").optional(),
  dueDate: Joi.date().iso().allow(null).optional(),
  link: Joi.string().trim().max(500).allow("", null).optional(),
  done: Joi.boolean().optional(),
  assigneeId: Joi.number().integer().allow(null).optional(),
}).min(1);

const subtaskSchema = Joi.object({
  title: Joi.string().trim().min(1).max(255).required(),
});

const updateSubtaskSchema = Joi.object({
  title: Joi.string().trim().min(1).max(255).optional(),
  done: Joi.boolean().optional(),
}).min(1);

const commentSchema = Joi.object({
  content: Joi.string().trim().min(1).max(2000).required(),
});

// ---- Helpers ----

/**
 * Load the task and verify the requesting user owns or is a member of its project.
 * @returns {Promise<object>} task row (with project info)
 */
const resolveTaskWithAccess = async (taskId, userId) => {
  const task = await taskModel.findById(taskId);
  if (!task) throw createError(404, "Task not found");

  const project = await projectModel.findById(task.project_id);
  if (!project) throw createError(404, "Project not found");

  const member = await projectModel.findMember(project.id, userId);
  if (project.owner_id !== userId && !member) {
    throw createError(403, "You do not have access to this task");
  }
  return { task, project };
};

const validateStepOwnership = async (projectId, stepId) => {
  if (stepId === undefined || stepId === null) return;
  const step = await projectModel.findStepById(stepId);
  if (!step || step.project_id !== Number(projectId)) {
    throw createError(422, "Invalid step for this project");
  }
};

// ---- Tasks ----

// POST /project/:id/task — create a task in the given project
const create = async (req, res, next) => {
  try {
    const project = await projectModel.findById(req.params.id);
    if (!project) throw createError(404, "Project not found");

    const member = await projectModel.findMember(project.id, req.user.id);
    if (project.owner_id !== req.user.id && !member) {
      throw createError(403, "You are not a member of this project");
    }

    const fields = await createTaskSchema.validateAsync(req.body);
    await validateStepOwnership(project.id, fields.stepId);

    const position =
      fields.stepId === undefined || fields.stepId === null
        ? 0
        : (await taskModel.maxPosition(project.id, fields.stepId)) + 1;

    const task = await taskModel.create({
      projectId: project.id,
      stepId: fields.stepId ?? null,
      title: fields.title,
      description: fields.description ?? null,
      priority: fields.priority ?? "medium",
      dueDate: fields.dueDate ?? null,
      link: fields.link ?? null,
      assigneeId: fields.assigneeId ?? null,
      position,
    });

    res.status(201).json(task);
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// PUT /task/:id — update task (move step, toggle done, edit fields)
const update = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);

    const fields = await updateTaskSchema.validateAsync(req.body);
    await validateStepOwnership(task.project_id, fields.stepId);

    const mapped = {
      title: fields.title,
      description: fields.description === undefined ? undefined : fields.description || null,
      step_id: fields.stepId,
      priority: fields.priority,
      due_date: fields.dueDate === undefined ? undefined : fields.dueDate || null,
      link: fields.link === undefined ? undefined : fields.link || null,
      done: fields.done,
      assignee_id: fields.assigneeId === undefined ? undefined : fields.assigneeId || null,
    };

    // When moving between steps, re-stack at the end of the target step
    if (fields.stepId !== undefined && fields.stepId !== null && fields.stepId !== task.step_id) {
      mapped.position = (await taskModel.maxPosition(task.project_id, fields.stepId)) + 1;
    }

    await taskModel.update(task.id, mapped);
    res.status(200).json({ id: task.id });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// DELETE /task/:id — remove a task
const remove = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);
    await taskModel.remove(task.id);
    res.status(200).json({ message: "Task Deleted" });
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// ---- Subtasks ----

// GET /task/:id/subtask
const listSubtasks = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);
    const subtasks = await taskModel.listSubtasks(task.id);
    res.status(200).json(subtasks);
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// POST /task/:id/subtask
const addSubtask = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);
    const { title } = await subtaskSchema.validateAsync(req.body);

    const position = (await taskModel.maxSubtaskPosition(task.id)) + 1;
    const subtask = await taskModel.createSubtask(task.id, title, position);

    res.status(201).json(subtask);
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// PUT /task/:id/subtask/:subtaskId — rename / toggle
const updateSubtask = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);
    const fields = await updateSubtaskSchema.validateAsync(req.body);

    const subtask = await taskModel.findSubtaskById(req.params.subtaskId);
    if (!subtask || subtask.task_id !== task.id) {
      return next(createError(404, "Subtask not found"));
    }

    await taskModel.updateSubtask(subtask.id, fields);
    res.status(200).json({ id: subtask.id });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// DELETE /task/:id/subtask/:subtaskId
const removeSubtask = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);
    const subtask = await taskModel.findSubtaskById(req.params.subtaskId);
    if (!subtask || subtask.task_id !== task.id) {
      return next(createError(404, "Subtask not found"));
    }

    await taskModel.removeSubtask(subtask.id);
    res.status(200).json({ message: "Subtask Deleted" });
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// ---- Comments ----

// GET /task/:id/comment
const listComments = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);
    const comments = await taskModel.listComments(task.id);
    res.status(200).json(comments);
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// POST /task/:id/comment
const addComment = async (req, res, next) => {
  try {
    const { task } = await resolveTaskWithAccess(req.params.id, req.user.id);
    const { content } = await commentSchema.validateAsync(req.body);

    const comment = await taskModel.createComment(task.id, req.user.id, content);
    res.status(201).json({ ...comment, full_name: req.user.full_name });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

module.exports = {
  create,
  update,
  remove,
  listSubtasks,
  addSubtask,
  updateSubtask,
  removeSubtask,
  listComments,
  addComment,
};
