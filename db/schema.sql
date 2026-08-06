-- JustDo database schema
-- Execute via: mcp-cli call db-mcp execute_sql '{ "sql": "<contents>" }'
-- Or: mysql -u dbadmin -p justdo < schema.sql

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  -- Avatar stored as a binary blob (MEDIUMBLOB, up to 16MB) with its MIME type.
  -- The API returns it as a `data:<mime>;base64,...` URL built from these columns.
  avatar MEDIUMBLOB NULL,
  avatar_mime VARCHAR(50) NULL,
  plan ENUM('free', 'pro') NOT NULL DEFAULT 'free',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Migration for existing databases:
-- ALTER TABLE users
--   ADD COLUMN avatar MEDIUMBLOB NULL AFTER updated_at,
--   ADD COLUMN avatar_mime VARCHAR(50) NULL AFTER avatar,
--   ADD COLUMN plan ENUM('free','pro') NOT NULL DEFAULT 'free' AFTER avatar_mime;

-- Paid subscriptions (Paystack, non-webhook flow: initialize -> inline popup -> verify).
-- One successful payment grants 30 days of 'pro'. Renewal is a new payment; cancel
-- keeps access until ends_at. No auto-charge.
CREATE TABLE IF NOT EXISTS subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  plan ENUM('pro') NOT NULL DEFAULT 'pro',
  status ENUM('pending', 'active', 'cancelled', 'expired') NOT NULL DEFAULT 'pending',
  amount_ngn INT NOT NULL DEFAULT 7999,
  paystack_reference VARCHAR(100) NULL,
  started_at DATETIME NULL,
  ends_at DATETIME NULL,
  -- End-of-period reminder flags (set by the subscription reminder scheduler).
  reminder_3d_sent TINYINT(1) NOT NULL DEFAULT 0,
  reminder_2d_sent TINYINT(1) NOT NULL DEFAULT 0,
  reminder_1d_sent TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Migration for existing databases:
-- ALTER TABLE subscriptions
--   ADD COLUMN reminder_3d_sent TINYINT(1) NOT NULL DEFAULT 0 AFTER ends_at,
--   ADD COLUMN reminder_2d_sent TINYINT(1) NOT NULL DEFAULT 0 AFTER reminder_3d_sent,
--   ADD COLUMN reminder_1d_sent TINYINT(1) NOT NULL DEFAULT 0 AFTER reminder_2d_sent;

CREATE TABLE IF NOT EXISTS projects (
  id INT AUTO_INCREMENT PRIMARY KEY,
  owner_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_steps (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_members (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  user_id INT NOT NULL,
  added_by INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_project_user (project_id, user_id),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (added_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  step_id INT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  priority ENUM('low', 'medium', 'high') NOT NULL DEFAULT 'medium',
  due_date DATE NULL,
  link VARCHAR(500),
  done TINYINT(1) NOT NULL DEFAULT 0,
  assignee_id INT NULL,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (step_id) REFERENCES project_steps(id) ON DELETE SET NULL,
  FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS task_subtasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  done TINYINT(1) NOT NULL DEFAULT 0,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS task_comments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  user_id INT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Password reset tokens (nodemailer flow). Token is stored hashed (sha256).
CREATE TABLE IF NOT EXISTS password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Project invites for emails that aren't registered yet: when they sign up with
-- that email, they are automatically added as members of the invited projects.
CREATE TABLE IF NOT EXISTS project_invites (
  id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  email VARCHAR(255) NOT NULL,
  invited_by INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_project_email (project_id, email),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
