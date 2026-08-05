const { query } = require("./query");

// ---- Tasks ----

const listByProject = (projectId) =>
  query(
    `SELECT t.id, t.project_id, t.step_id, t.title, t.description, t.priority,
            t.due_date, t.link, t.done, t.assignee_id, t.position,
            a.full_name AS assignee_name,
            (SELECT COUNT(*) FROM task_subtasks ts WHERE ts.task_id = t.id) AS subtask_total,
            (SELECT COUNT(*) FROM task_subtasks ts WHERE ts.task_id = t.id AND ts.done = 1) AS subtask_done,
            (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count
     FROM tasks t
     LEFT JOIN users a ON a.id = t.assignee_id
     WHERE t.project_id = ?
     ORDER BY t.position ASC, t.created_at ASC`,
    [projectId]
  );

const findById = (id) =>
  query(
    `SELECT t.*, a.full_name AS assignee_name
     FROM tasks t
     LEFT JOIN users a ON a.id = t.assignee_id
     WHERE t.id = ? LIMIT 1`,
    [id]
  ).then((rows) => rows[0] || null);

const create = ({
  projectId,
  stepId,
  title,
  description,
  priority,
  dueDate,
  link,
  assigneeId,
  position,
}) =>
  query(
    `INSERT INTO tasks (project_id, step_id, title, description, priority, due_date, link, assignee_id, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [projectId, stepId, title, description, priority, dueDate, link, assigneeId, position]
  ).then((result) => ({ id: result.insertId, project_id: projectId }));

const update = (id, fields) => {
  const allowed = {
    step_id: "step_id",
    title: "title",
    description: "description",
    priority: "priority",
    due_date: "due_date",
    link: "link",
    done: "done",
    assignee_id: "assignee_id",
    position: "position",
  };
  const updates = [];
  const values = [];
  Object.keys(fields).forEach((key) => {
    if (allowed[key] && fields[key] !== undefined) {
      updates.push(`${allowed[key]} = ?`);
      values.push(fields[key]);
    }
  });
  if (updates.length === 0) return Promise.resolve({ id });
  values.push(id);
  return query(`UPDATE tasks SET ${updates.join(", ")} WHERE id = ?`, values).then(
    () => ({ id })
  );
};

const remove = (id) => query("DELETE FROM tasks WHERE id = ?", [id]);

const maxPosition = (projectId, stepId) =>
  query(
    "SELECT COALESCE(MAX(position), -1) AS maxPos FROM tasks WHERE project_id = ? AND step_id = ?",
    [projectId, stepId]
  ).then((rows) => rows[0]?.maxPos ?? -1);

// ---- Subtasks ----

const listSubtasks = (taskId) =>
  query(
    "SELECT id, task_id, title, done FROM task_subtasks WHERE task_id = ? ORDER BY position ASC, id ASC",
    [taskId]
  );

const createSubtask = (taskId, title, position) =>
  query(
    "INSERT INTO task_subtasks (task_id, title, position) VALUES (?, ?, ?)",
    [taskId, title, position]
  ).then((result) => ({ id: result.insertId, task_id: taskId, title, done: 0 }));

const findSubtaskById = (id) =>
  query("SELECT * FROM task_subtasks WHERE id = ? LIMIT 1", [id]).then(
    (rows) => rows[0] || null
  );

const updateSubtask = (id, { title, done }) => {
  const updates = [];
  const values = [];
  if (title !== undefined) {
    updates.push("title = ?");
    values.push(title);
  }
  if (done !== undefined) {
    updates.push("done = ?");
    values.push(done ? 1 : 0);
  }
  if (updates.length === 0) return Promise.resolve({ id });
  values.push(id);
  return query(`UPDATE task_subtasks SET ${updates.join(", ")} WHERE id = ?`, values).then(
    () => ({ id })
  );
};

const removeSubtask = (id) => query("DELETE FROM task_subtasks WHERE id = ?", [id]);

const maxSubtaskPosition = (taskId) =>
  query(
    "SELECT COALESCE(MAX(position), -1) AS maxPos FROM task_subtasks WHERE task_id = ?",
    [taskId]
  ).then((rows) => rows[0]?.maxPos ?? -1);

// ---- Comments ----

const listComments = (taskId) =>
  query(
    `SELECT tc.id, tc.task_id, tc.user_id, tc.content, tc.created_at, u.full_name
     FROM task_comments tc
     JOIN users u ON u.id = tc.user_id
     WHERE tc.task_id = ?
     ORDER BY tc.created_at ASC`,
    [taskId]
  );

const createComment = (taskId, userId, content) =>
  query(
    "INSERT INTO task_comments (task_id, user_id, content) VALUES (?, ?, ?)",
    [taskId, userId, content]
  ).then((result) => ({ id: result.insertId, task_id: taskId, user_id: userId, content }));

module.exports = {
  listByProject,
  findById,
  create,
  update,
  remove,
  maxPosition,
  listSubtasks,
  createSubtask,
  findSubtaskById,
  updateSubtask,
  removeSubtask,
  maxSubtaskPosition,
  listComments,
  createComment,
};
