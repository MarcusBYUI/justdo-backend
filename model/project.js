const { query } = require("./query");

// ---- Projects ----

const listByOwner = (ownerId) =>
  query(
    `SELECT id, name, description, created_at
     FROM projects
     WHERE owner_id = ?
     ORDER BY created_at DESC`,
    [ownerId]
  );

/**
 * List the projects a user can see: ones they own OR ones they were added to
 * as a member (collaboration invites become memberships on signup).
 * @param {number} userId
 */
const listForUser = (userId) =>
  query(
    `SELECT DISTINCT p.id, p.owner_id, p.name, p.description, p.created_at
     FROM projects p
     LEFT JOIN project_members pm ON pm.project_id = p.id
     WHERE p.owner_id = ? OR pm.user_id = ?
     ORDER BY p.created_at DESC`,
    [userId, userId]
  );

const findById = (id) =>
  query(
    "SELECT id, owner_id, name, description, created_at FROM projects WHERE id = ? LIMIT 1",
    [id]
  ).then((rows) => rows[0] || null);

const create = (ownerId, name, description) =>
  query(
    "INSERT INTO projects (owner_id, name, description) VALUES (?, ?, ?)",
    [ownerId, name, description]
  ).then((result) => ({
    id: result.insertId,
    owner_id: ownerId,
    name,
    description,
  }));

const update = (id, { name, description }) => {
  const updates = [];
  const values = [];
  if (name !== undefined) {
    updates.push("name = ?");
    values.push(name);
  }
  if (description !== undefined) {
    updates.push("description = ?");
    values.push(description);
  }
  if (updates.length === 0) return Promise.resolve({ id });
  values.push(id);
  return query(`UPDATE projects SET ${updates.join(", ")} WHERE id = ?`, values).then(
    () => ({ id })
  );
};

const remove = (id) => query("DELETE FROM projects WHERE id = ?", [id]);

const countByOwner = (ownerId) =>
  query("SELECT COUNT(*) AS count FROM projects WHERE owner_id = ?", [ownerId]).then(
    (rows) => rows[0]?.count ?? 0
  );

// ---- Steps (columns) ----

const listSteps = (projectId) =>
  query(
    "SELECT id, project_id, name, position FROM project_steps WHERE project_id = ? ORDER BY position ASC",
    [projectId]
  );

const findStepById = (id) =>
  query("SELECT * FROM project_steps WHERE id = ? LIMIT 1", [id]).then(
    (rows) => rows[0] || null
  );

const createStep = (projectId, name, position) =>
  query(
    "INSERT INTO project_steps (project_id, name, position) VALUES (?, ?, ?)",
    [projectId, name, position]
  ).then((result) => ({ id: result.insertId, project_id: projectId, name, position }));

const renameStep = (id, name) =>
  query("UPDATE project_steps SET name = ? WHERE id = ?", [name, id]).then(() => ({ id, name }));

const maxStepPosition = (projectId) =>
  query(
    "SELECT COALESCE(MAX(position), -1) AS maxPos FROM project_steps WHERE project_id = ?",
    [projectId]
  ).then((rows) => rows[0]?.maxPos ?? -1);

const removeStep = (id) => query("DELETE FROM project_steps WHERE id = ?", [id]);

// ---- Members ----

const listMembers = (projectId) =>
  query(
    `SELECT pm.id, pm.project_id, pm.user_id, pm.added_by, u.full_name, u.email
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     WHERE pm.project_id = ?
     ORDER BY pm.created_at ASC`,
    [projectId]
  );

const findMember = (projectId, userId) =>
  query(
    "SELECT * FROM project_members WHERE project_id = ? AND user_id = ? LIMIT 1",
    [projectId, userId]
  ).then((rows) => rows[0] || null);

const addMember = (projectId, userId, addedBy) =>
  query(
    "INSERT INTO project_members (project_id, user_id, added_by) VALUES (?, ?, ?)",
    [projectId, userId, addedBy]
  ).then((result) => ({ id: result.insertId, project_id: projectId, user_id: userId }));

const removeMember = (projectId, userId) =>
  query(
    "DELETE FROM project_members WHERE project_id = ? AND user_id = ?",
    [projectId, userId]
  );

// ---- Invites (for emails not registered yet) ----

/**
 * All invites sent to an email — used on signup to auto-add the new user to
 * the invited projects.
 * @param {string} email
 */
const findInvitesByEmail = (email) =>
  query(
    `SELECT pi.id, pi.project_id, pi.invited_by, p.name AS project_name
     FROM project_invites pi
     JOIN projects p ON p.id = pi.project_id
     WHERE pi.email = ?`,
    [email]
  );

/**
 * Upsert an invite for a (project, email) pair — re-inviting refreshes the
 * inviter. (Alias syntax avoids the deprecated VALUES() in MySQL 8.0.20+.)
 * @param {number} projectId
 * @param {string} email
 * @param {number} invitedBy
 */
const createInvite = (projectId, email, invitedBy) =>
  query(
    `INSERT INTO project_invites (project_id, email, invited_by)
     VALUES (?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE invited_by = new.invited_by`,
    [projectId, email, invitedBy]
  );

/**
 * Remove all invites for an email after the user signs up and is added.
 * @param {string} email
 */
const deleteInvitesByEmail = (email) =>
  query("DELETE FROM project_invites WHERE email = ?", [email]);

/**
 * Remove a single invite (used when an invitee is added as an existing user,
 * so no stale invite rows linger).
 * @param {number} projectId
 * @param {string} email
 */
const deleteInvite = (projectId, email) =>
  query("DELETE FROM project_invites WHERE project_id = ? AND email = ?", [projectId, email]);

module.exports = {
  listByOwner,
  listForUser,
  findById,
  create,
  update,
  remove,
  countByOwner,
  listSteps,
  findStepById,
  createStep,
  renameStep,
  maxStepPosition,
  removeStep,
  listMembers,
  findMember,
  addMember,
  removeMember,
  findInvitesByEmail,
  createInvite,
  deleteInvitesByEmail,
  deleteInvite,
};
