// Create or reset a workspace login.
// Usage: node server/create-user.js <email> [admin|editor|viewer]
// Uses DB_* / MYSQL* variables from the environment (or .env). Set USER_PASSWORD to choose
// the password; otherwise a random one is generated and printed once.
import 'dotenv/config'
import mysql from 'mysql2/promise'
import { randomBytes, randomUUID } from 'node:crypto'
import { passwordHash } from './auth.js'

const email = (process.argv[2] || '').trim().toLowerCase()
const role = process.argv[3] || 'admin'
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['admin', 'editor', 'viewer'].includes(role)) {
  console.error('Usage: node server/create-user.js <email> [admin|editor|viewer]')
  process.exit(1)
}
const password = process.env.USER_PASSWORD || randomBytes(12).toString('base64url')
if (password.length < 12) {
  console.error('USER_PASSWORD must be at least 12 characters.')
  process.exit(1)
}
const tenantId = process.env.TENANT_ID || '11111111-1111-4111-8111-111111111111'
const db = await mysql.createConnection({
  host: process.env.DB_HOST || process.env.MYSQLHOST,
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
  user: process.env.DB_USER || process.env.MYSQLUSER,
  password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD,
  database: process.env.DB_NAME || process.env.MYSQLDATABASE,
})
try {
  const [tenants] = await db.execute('SELECT id FROM tenants WHERE id = ?', [tenantId])
  if (!tenants.length) throw new Error(`Tenant ${tenantId} not found. Load server/schema.sql first.`)
  const [result] = await db.execute(
    `INSERT INTO auth_users (id, tenant_id, email, password_hash, role, status)
     VALUES (?, ?, ?, ?, ?, 'active')
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = VALUES(role), status = 'active'`,
    [randomUUID(), tenantId, email, await passwordHash(password), role],
  )
  console.log(`${result.affectedRows === 1 ? 'Created' : 'Updated'} ${email} (${role}).`)
  if (!process.env.USER_PASSWORD) console.log(`Temporary password: ${password}`)
} finally {
  await db.end()
}
