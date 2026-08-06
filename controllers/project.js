const Joi = require("joi");
const createError = require("http-errors");

const projectModel = require("../model/project");
const { findByEmail } = require("../model/user");
const { listByProject } = require("../model/task");
const { getEffectivePlan } = require("../model/subscription");
const { FREE_PROJECT_LIMIT } = require("../config/plans");
const { sendProjectAddedEmail, sendProjectInviteEmail } = require("../services/mailer");

// ---- Request validation schemas ----

const createProjectSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).required(),
  description: Joi.string().trim().max(2000).allow("").optional(),
  steps: Joi.array().items(Joi.string().trim().min(1).max(100)).optional(),
});

const updateProjectSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).optional(),
  description: Joi.string().trim().max(2000).allow("").optional(),
}).min(1);

const addMemberSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required(),
});

const stepSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).required(),
});

const DEFAULT_STEPS = ["Pending", "In Progress", "Completed"];

// ---- Helpers ----

const projectNotFound = () => createError(404, "Project not found");

/**
 * Resolve the project or 404.
 * @returns {Promise<object>} project row
 */
const resolveProject = async (projectId) => {
  const project = await projectModel.findById(projectId);
  if (!project) throw projectNotFound();
  return project;
};

/**
 * Ensure the requesting user owns the project (owner only for admin ops).
 */
const ensureOwner = (project, userId) => {
  if (project.owner_id !== userId) {
    throw createError(403, "You do not have permission to manage this project");
  }
};

/**
 * Ensure the requesting user can access the project (owner or member).
 */
const ensureAccess = async (project, userId) => {
  if (project.owner_id === userId) return true;
  const member = await projectModel.findMember(project.id, userId);
  if (!member) {
    throw createError(403, "You are not a member of this project");
  }
  return true;
};

// ---- Projects ----

// GET /project — list my projects (owned or shared with me as a member)
const list = async (req, res, next) => {
  try {
    const projects = await projectModel.listForUser(req.user.id);
    res.status(200).json(projects);
  } catch (error) {
    next(createError(500, error.message));
  }
};

// GET /project/:id — full project payload: steps, members, tasks
const get = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    await ensureAccess(project, req.user.id);

    const [steps, members, tasks] = await Promise.all([
      projectModel.listSteps(project.id),
      projectModel.listMembers(project.id),
      listByProject(project.id),
    ]);

    res.status(200).json({ ...project, steps, members, tasks });
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// POST /project — create with name, description, and optional initial steps
const create = async (req, res, next) => {
  try {
    const { name, description, steps } = await createProjectSchema.validateAsync(req.body);

    // Enforce the free plan project limit before creating anything.
    const plan = await getEffectivePlan(req.user.id);
    if (plan === "free") {
      const count = await projectModel.countByOwner(req.user.id);
      if (count >= FREE_PROJECT_LIMIT) {
        return next(
          createError(
            402,
            `Free plan allows up to ${FREE_PROJECT_LIMIT} project. Upgrade to Pro for unlimited projects.`
          )
        );
      }
    }

    const project = await projectModel.create(req.user.id, name, description || null);

    const stepNames = steps?.length ? steps : DEFAULT_STEPS;
    let position = 0;
    const createdSteps = [];
    for (const stepName of stepNames) {
      createdSteps.push(await projectModel.createStep(project.id, stepName, position++));
    }

    // Owner is implicitly a member
    await projectModel.addMember(project.id, req.user.id, req.user.id);

    res.status(201).json({ ...project, steps: createdSteps });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(createError(500, error.message));
  }
};

// PUT /project/:id — update name and/or description
const update = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    ensureOwner(project, req.user.id);

    const fields = await updateProjectSchema.validateAsync(req.body);
    await projectModel.update(project.id, fields);

    res.status(200).json({ ...project, ...fields });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// DELETE /project/:id — remove the project and everything under it
const remove = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    ensureOwner(project, req.user.id);

    await projectModel.remove(project.id);
    res.status(200).json({ message: "Project Deleted" });
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// ---- Members ----

// POST /project/:id/member — add a collaborator by email.
// Registered users become members immediately (and get an email). Emails with
// no account get an invite (and an email) — they're added automatically when
// they sign up.
const addMember = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    ensureOwner(project, req.user.id);

    const { email } = await addMemberSchema.validateAsync(req.body);
    if (email === req.user.email) {
      return next(createError(409, "That is your own email — you already have access"));
    }

    const user = await findByEmail(email);
    if (!user) {
      // Not a registered account yet — store the invite so signup auto-joins.
      await projectModel.createInvite(project.id, email, req.user.id);
      // Fire-and-forget so SMTP latency never blocks the response.
      sendProjectInviteEmail(email, project.name, req.user.full_name).catch((error) =>
        console.error("[mailer] invite send failed:", error.message)
      );
      return res.status(201).json({
        invited: true,
        project_id: project.id,
        email,
        message: `Invite sent to ${email} — they'll get access once they sign up.`,
      });
    }

    if (user.id === project.owner_id) {
      return next(createError(409, "The project owner is already a member"));
    }

    const existing = await projectModel.findMember(project.id, user.id);
    if (existing) {
      return next(createError(409, "That user is already a member"));
    }

    const member = await projectModel.addMember(project.id, user.id, req.user.id);
    // Clear any stale invite for this pair (they signed up already).
    await projectModel.deleteInvite(project.id, email);
    // Fire-and-forget so SMTP latency never blocks the response.
    sendProjectAddedEmail(user.email, user.full_name, project.name, req.user.full_name).catch(
      (error) => console.error("[mailer] add-member send failed:", error.message)
    );

    res.status(201).json({
      id: member.id,
      project_id: project.id,
      user_id: user.id,
      full_name: user.full_name,
      email: user.email,
    });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// GET /project/:id/member — list members
const listMembers = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    await ensureAccess(project, req.user.id);

    const members = await projectModel.listMembers(project.id);
    res.status(200).json(members);
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// DELETE /project/:id/member/:userId — remove a member
const removeMember = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    ensureOwner(project, req.user.id);

    const userId = Number(req.params.userId);
    const member = await projectModel.findMember(project.id, userId);
    if (!member) {
      return next(createError(404, "Member not found"));
    }
    if (userId === project.owner_id) {
      return next(createError(409, "Cannot remove the project owner"));
    }

    await projectModel.removeMember(project.id, userId);
    res.status(200).json({ message: "Member Removed" });
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

// ---- Steps ----

// POST /project/:id/step — append a step/column
const addStep = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    ensureOwner(project, req.user.id);

    const { name } = await stepSchema.validateAsync(req.body);
    const position = (await projectModel.maxStepPosition(project.id)) + 1;
    const step = await projectModel.createStep(project.id, name, position);

    res.status(201).json(step);
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// PUT /project/:id/step/:stepId — rename a step
const renameStep = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    ensureOwner(project, req.user.id);

    const { name } = await stepSchema.validateAsync(req.body);
    const step = await projectModel.findStepById(req.params.stepId);
    if (!step || step.project_id !== project.id) {
      return next(createError(404, "Step not found"));
    }

    await projectModel.renameStep(step.id, name);
    res.status(200).json({ id: step.id, project_id: project.id, name, position: step.position });
  } catch (error) {
    if (error.isJoi) return next(createError(422, error.message));
    next(error.status ? error : createError(500, error.message));
  }
};

// DELETE /project/:id/step/:stepId — remove a step
const removeStep = async (req, res, next) => {
  try {
    const project = await resolveProject(req.params.id);
    ensureOwner(project, req.user.id);

    const step = await projectModel.findStepById(req.params.stepId);
    if (!step || step.project_id !== project.id) {
      return next(createError(404, "Step not found"));
    }

    await projectModel.removeStep(step.id);
    res.status(200).json({ message: "Step Deleted" });
  } catch (error) {
    next(error.status ? error : createError(500, error.message));
  }
};

module.exports = {
  list,
  get,
  create,
  update,
  remove,
  addMember,
  listMembers,
  removeMember,
  addStep,
  renameStep,
  removeStep,
};
