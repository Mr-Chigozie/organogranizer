CREATE TABLE IF NOT EXISTS tenants (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(100) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS auth_users (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(200) NOT NULL,
  role ENUM('admin', 'editor', 'viewer') NOT NULL DEFAULT 'viewer',
  status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY tenant_user_email (tenant_id, email),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  csrf_token CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE CASCADE,
  INDEX session_expiry (expires_at)
);

CREATE TABLE IF NOT EXISTS auth_invitations (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  email VARCHAR(254) NOT NULL,
  role ENUM('admin', 'editor', 'viewer') NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  created_by CHAR(36) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES auth_users(id),
  INDEX invitation_expiry (expires_at)
);

CREATE TABLE IF NOT EXISTS org_units (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  parent_id CHAR(36) NULL,
  name VARCHAR(150) NOT NULL,
  code VARCHAR(50),
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  cost_centre VARCHAR(50),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY tenant_unit_name (tenant_id, name),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (parent_id) REFERENCES org_units(id)
);

CREATE TABLE IF NOT EXISTS employees (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  employee_number VARCHAR(50),
  name VARCHAR(150) NOT NULL,
  email VARCHAR(200),
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  UNIQUE KEY tenant_employee_number (tenant_id, employee_number),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS positions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  org_unit_id CHAR(36) NOT NULL,
  title VARCHAR(150) NOT NULL,
  grade VARCHAR(50),
  headcount_budget INT NOT NULL DEFAULT 1,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (org_unit_id) REFERENCES org_units(id)
);

CREATE TABLE IF NOT EXISTS position_assignments (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  position_id CHAR(36) NOT NULL,
  employee_id CHAR(36) NOT NULL,
  assignment_type ENUM('primary', 'acting', 'temporary') NOT NULL DEFAULT 'primary',
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (position_id) REFERENCES positions(id),
  FOREIGN KEY (employee_id) REFERENCES employees(id),
  INDEX active_position_assignment (position_id, effective_to)
);

CREATE TABLE IF NOT EXISTS reporting_relationships (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  position_id CHAR(36) NOT NULL,
  manager_position_id CHAR(36) NOT NULL,
  type ENUM('primary', 'matrix') NOT NULL DEFAULT 'primary',
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (position_id) REFERENCES positions(id),
  FOREIGN KEY (manager_position_id) REFERENCES positions(id),
  INDEX reporting_chain (position_id, type, effective_to)
);

CREATE TABLE IF NOT EXISTS change_requests (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  request_type VARCHAR(60) NOT NULL,
  title VARCHAR(200) NOT NULL,
  reason TEXT,
  status ENUM('draft', 'submitted', 'approved', 'rejected') NOT NULL DEFAULT 'draft',
  effective_date DATE NULL,
  requested_by VARCHAR(150) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS approval_actions (
  id CHAR(36) PRIMARY KEY,
  change_request_id CHAR(36) NOT NULL,
  approver VARCHAR(150) NOT NULL,
  decision ENUM('approved', 'rejected', 'revision_requested') NOT NULL,
  comments TEXT,
  step_number INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (change_request_id) REFERENCES change_requests(id)
);

CREATE TABLE IF NOT EXISTS structure_versions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  version_number INT NOT NULL,
  status ENUM('draft', 'published', 'archived') NOT NULL,
  effective_from DATE NULL,
  snapshot_json JSON,
  created_by VARCHAR(150),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY tenant_version (tenant_id, version_number),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE TABLE IF NOT EXISTS audit_events (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  actor VARCHAR(150) NOT NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

INSERT IGNORE INTO tenants (id, name, slug)
VALUES ('11111111-1111-4111-8111-111111111111', 'Pyrich Group', 'pyrich-group');
