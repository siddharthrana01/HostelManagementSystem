-- Run this complete script in MySQL Workbench before starting the Java app.
CREATE DATABASE IF NOT EXISTS hostel_hub
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE hostel_hub;

CREATE TABLE IF NOT EXISTS hostel_app_state (
  id TINYINT NOT NULL PRIMARY KEY,
  app_data JSON NOT NULL,
  app_settings JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS app_users (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(40) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  role VARCHAR(20) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS app_migrations (
  migration_key VARCHAR(120) NOT NULL PRIMARY KEY,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS roles (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  role_key VARCHAR(40) NOT NULL UNIQUE,
  role_name VARCHAR(80) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permissions (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  module_key VARCHAR(40) NOT NULL,
  action_key VARCHAR(20) NOT NULL,
  UNIQUE KEY uq_module_action (module_key, action_key)
);

CREATE TABLE IF NOT EXISTS staff_details (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE,
  role_id BIGINT NULL,
  full_name VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  mobile VARCHAR(20) NOT NULL,
  designation VARCHAR(80) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_permissions (
  staff_id BIGINT NOT NULL,
  permission_id BIGINT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (staff_id, permission_id)
);

CREATE TABLE IF NOT EXISTS staff_tasks (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  staff_id BIGINT NOT NULL,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(1000) NOT NULL,
  due_date DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_staff_tasks_staff_created (staff_id, created_at, id)
);

INSERT IGNORE INTO roles (role_key, role_name) VALUES
  ('WARDEN', 'Warden'), ('MESS_MANAGER', 'Mess Manager'), ('ACCOUNTANT', 'Accountant'),
  ('SECURITY', 'Security Staff'), ('GENERAL', 'General Staff');

INSERT IGNORE INTO permissions (module_key, action_key)
SELECT modules.module_key, actions.action_key
FROM (
  SELECT 'dashboard' module_key UNION ALL SELECT 'students' UNION ALL SELECT 'rooms' UNION ALL
  SELECT 'attendance' UNION ALL SELECT 'mess' UNION ALL SELECT 'notices' UNION ALL
  SELECT 'payments' UNION ALL SELECT 'requests' UNION ALL SELECT 'complaints' UNION ALL SELECT 'reports'
) modules
CROSS JOIN (
  SELECT 'view' action_key UNION ALL SELECT 'add' UNION ALL SELECT 'edit' UNION ALL
  SELECT 'delete' UNION ALL SELECT 'approve' UNION ALL SELECT 'reject'
) actions;

-- Dedicated local account used by the Java app (not the MySQL root account).
CREATE USER IF NOT EXISTS 'hostel_app'@'localhost' IDENTIFIED BY 'HostelHubLocal2026!';
ALTER USER 'hostel_app'@'localhost' IDENTIFIED BY 'HostelHubLocal2026!';
GRANT SELECT, INSERT, UPDATE, CREATE ON hostel_hub.* TO 'hostel_app'@'localhost';

CREATE USER IF NOT EXISTS 'hostel_app'@'127.0.0.1' IDENTIFIED BY 'HostelHubLocal2026!';
ALTER USER 'hostel_app'@'127.0.0.1' IDENTIFIED BY 'HostelHubLocal2026!';
GRANT SELECT, INSERT, UPDATE, CREATE ON hostel_hub.* TO 'hostel_app'@'127.0.0.1';
