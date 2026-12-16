import 'dotenv/config'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import mysql from 'mysql2/promise'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createAuth } from './auth.js'

const app = express()
const port = Number(process.env.PORT || 4000)
const tenantId = process.env.TENANT_ID || '11111111-1111-4111-8111-111111111111'
const production = process.env.NODE_ENV === 'production'
const allowedOrigins = (process.env.ALLOWED_ORIGINS || (production ? '' : 'http://localhost:5173'))
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)
const dbHost = process.env.DB_HOST || process.env.MYSQLHOST || (production ? '' : 'localhost')
const dbPassword = process.env.DB_PASSWORD || process.env.MYSQLPASSWORD || ''
if (!dbHost || (production && !dbPassword)) {
  throw new Error('Configure DB_HOST/MYSQLHOST and DB_PASSWORD/MYSQLPASSWORD before starting the API.')
}

const colorsByUnit = {
  'Executive Office': 'violet',
  Operations: 'blue',
  Sales: 'orange',
  Finance: 'pink',
  Procurement: 'empty',
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

app.set('trust proxy', 1)
app.use(helmet())
app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.includes(origin))
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
}))
app.use(express.json({ limit: '100kb' }))

const db = mysql.createPool({
  host: dbHost,
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
  user: process.env.DB_USER || process.env.MYSQLUSER || 'root',
  password: dbPassword,
  database: process.env.DB_NAME || process.env.MYSQLDATABASE || 'organogram_engine',
  waitForConnections: true,
  connectionLimit: 10,
})

const auth = createAuth({
  db,
  tenantId,
  allowedOrigins,
  appBaseUrl: process.env.APP_BASE_URL,
  production,
})

app.use('/api/auth', auth.router)

app.get('/api/health', async (_req, res) => {
  try {
    await db.query('SELECT 1')
    res.json({ status: 'ok' })
  } catch (error) {
    console.error('Database health check failed:', error.message)
    res.status(503).json({ status: 'error' })
  }
})

app.get('/api/org-chart', auth.requireAuth, async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT p.id, p.title, u.name AS unit,
              COALESCE(e.name, 'Vacant position') AS name,
              e.id AS employee_id, r.manager_position_id
       FROM positions p
       JOIN org_units u ON u.id = p.org_unit_id AND u.tenant_id = p.tenant_id
       LEFT JOIN reporting_relationships r
         ON r.position_id = p.id AND r.tenant_id = p.tenant_id AND r.type = 'primary' AND r.effective_to IS NULL
       LEFT JOIN position_assignments a
         ON a.position_id = p.id AND a.tenant_id = p.tenant_id AND a.assignment_type = 'primary' AND a.effective_to IS NULL
       LEFT JOIN employees e ON e.id = a.employee_id AND e.tenant_id = p.tenant_id AND e.status = 'active'
       WHERE p.tenant_id = ? AND p.status = 'active'
       ORDER BY p.created_at, p.title`,
      [req.auth.tenantId],
    )
    const nodes = new Map(rows.map((row) => [row.id, {
      id: row.id,
      title: row.title,
      role: row.title,
      name: row.name,
      unit: row.unit,
      color: colorsByUnit[row.unit] || 'teal',
      initials: row.employee_id ? row.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() : '+',
      vacant: !row.employee_id,
      reports: [],
    }]))
    const roots = []
    for (const row of rows) {
      const node = nodes.get(row.id)
      const manager = nodes.get(row.manager_position_id)
      if (manager) manager.reports.push(node)
      else roots.push(node)
    }
    res.json(roots)
  } catch (error) {
    next(error)
  }
})

app.get('/api/dashboard', auth.requireAuth, async (req, res, next) => {
  try {
    const [[counts]] = await db.execute(
      `SELECT
         (SELECT COUNT(DISTINCT a.employee_id) FROM position_assignments a JOIN positions p ON p.id = a.position_id AND p.tenant_id = a.tenant_id
          WHERE a.tenant_id = ? AND a.effective_to IS NULL AND p.status = 'active') AS headcount,
         (SELECT COUNT(*) FROM org_units WHERE tenant_id = ? AND status = 'active') AS activeUnits,
         (SELECT COUNT(*) FROM positions p WHERE p.tenant_id = ? AND p.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM position_assignments a WHERE a.position_id = p.id AND a.tenant_id = p.tenant_id AND a.effective_to IS NULL)) AS vacancies,
         (SELECT COUNT(*) FROM change_requests WHERE tenant_id = ? AND status IN ('draft', 'submitted')) AS pendingRequests`,
      [req.auth.tenantId, req.auth.tenantId, req.auth.tenantId, req.auth.tenantId],
    )
    res.json(counts)
  } catch (error) {
    next(error)
  }
})

app.get('/api/change-requests', auth.requireAuth, async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT id, request_type AS type, title, reason, status, effective_date AS effectiveDate,
              requested_by AS requestedBy, created_at AS createdAt
       FROM change_requests
       WHERE tenant_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
      [req.auth.tenantId],
    )
    res.json(rows)
  } catch (error) {
    next(error)
  }
})

app.post('/api/positions', auth.requireAuth, auth.requireRole('admin', 'editor'), auth.requireCsrf, async (req, res, next) => {
  const body = req.body || {}
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const unit = typeof body.unit === 'string' ? body.unit.trim() : ''
  const managerTitle = typeof body.managerTitle === 'string'
    ? body.managerTitle.trim() || 'Chief Operating Officer'
    : body.managerTitle == null ? 'Chief Operating Officer' : ''
  if (!title || !unit || title.length > 150 || unit.length > 150) {
    return res.status(400).json({ error: 'A position title and department (up to 150 characters each) are required.' })
  }
  let connection
  let transactionStarted = false
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    transactionStarted = true
    const [units] = await connection.execute(
      'SELECT id FROM org_units WHERE tenant_id = ? AND name = ? AND status = ? LIMIT 1',
      [req.auth.tenantId, unit, 'active'],
    )
    if (!units.length) {
      await connection.rollback()
      transactionStarted = false
      return res.status(400).json({ error: `Department "${unit}" was not found in this organisation.` })
    }
    const [managers] = await connection.execute(
      'SELECT id FROM positions WHERE tenant_id = ? AND title = ? AND status = ? LIMIT 1',
      [req.auth.tenantId, managerTitle, 'active'],
    )
    if (!managers.length) {
      await connection.rollback()
      transactionStarted = false
      return res.status(400).json({ error: `Manager position "${managerTitle}" was not found.` })
    }
    const id = randomUUID()
    await connection.execute(
      'INSERT INTO positions (id, tenant_id, org_unit_id, title, status) VALUES (?, ?, ?, ?, ?)',
      [id, req.auth.tenantId, units[0].id, title, 'active'],
    )
    await connection.execute(
      `INSERT INTO reporting_relationships
       (id, tenant_id, position_id, manager_position_id, type, effective_from)
       VALUES (?, ?, ?, ?, 'primary', CURRENT_DATE)`,
      [randomUUID(), req.auth.tenantId, id, managers[0].id],
    )
    await connection.execute(
      'INSERT INTO audit_events (id, tenant_id, actor, action, entity_type, entity_id, reason) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [randomUUID(), req.auth.tenantId, req.auth.email, 'position.created', 'position', id, 'Created from the organisation dashboard'],
    )
    await connection.commit()
    transactionStarted = false
    res.status(201).json({
      id, title, unit, name: 'Vacant position', initials: '+',
      color: colorsByUnit[unit] || 'teal', vacant: true, reports: [],
    })
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback()
    next(error)
  } finally {
    connection?.release()
  }
})

app.patch('/api/positions/:id/manager', auth.requireAuth, auth.requireRole('admin', 'editor'), auth.requireCsrf, async (req, res, next) => {
  const positionId = req.params.id
  const managerId = typeof req.body?.managerId === 'string' ? req.body.managerId : ''
  if (!positionId || !managerId || positionId.length > 36 || managerId.length > 36) {
    return res.status(400).json({ error: 'A position and a new manager are required.' })
  }
  if (positionId === managerId) {
    return res.status(400).json({ error: 'A position cannot report to itself.' })
  }
  let connection
  let transactionStarted = false
  try {
    connection = await db.getConnection()
    await connection.beginTransaction()
    transactionStarted = true
    const [found] = await connection.execute(
      `SELECT id, title FROM positions WHERE tenant_id = ? AND status = 'active' AND id IN (?, ?) FOR UPDATE`,
      [req.auth.tenantId, positionId, managerId],
    )
    if (found.length !== 2) {
      await connection.rollback()
      transactionStarted = false
      return res.status(404).json({ error: 'Position or manager was not found.' })
    }
    // Walk up from the new manager: if we reach the moved position, the move would create a loop.
    const [links] = await connection.execute(
      `SELECT position_id, manager_position_id FROM reporting_relationships
       WHERE tenant_id = ? AND type = 'primary' AND effective_to IS NULL`,
      [req.auth.tenantId],
    )
    const managerOf = new Map(links.map((link) => [link.position_id, link.manager_position_id]))
    const seen = new Set()
    for (let current = managerId; current && !seen.has(current); current = managerOf.get(current)) {
      if (current === positionId) {
        await connection.rollback()
        transactionStarted = false
        return res.status(400).json({ error: 'A position cannot report to someone in its own reporting line.' })
      }
      seen.add(current)
    }
    if (managerOf.get(positionId) === managerId) {
      await connection.rollback()
      transactionStarted = false
      return res.json({ id: positionId, managerId })
    }
    await connection.execute(
      `UPDATE reporting_relationships SET effective_to = CURRENT_DATE
       WHERE tenant_id = ? AND position_id = ? AND type = 'primary' AND effective_to IS NULL`,
      [req.auth.tenantId, positionId],
    )
    await connection.execute(
      `INSERT INTO reporting_relationships
       (id, tenant_id, position_id, manager_position_id, type, effective_from)
       VALUES (?, ?, ?, ?, 'primary', CURRENT_DATE)`,
      [randomUUID(), req.auth.tenantId, positionId, managerId],
    )
    const managerTitle = found.find((row) => row.id === managerId).title
    await connection.execute(
      'INSERT INTO audit_events (id, tenant_id, actor, action, entity_type, entity_id, reason) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [randomUUID(), req.auth.tenantId, req.auth.email, 'position.moved', 'position', positionId, `Now reports to ${managerTitle} (moved on org chart)`],
    )
    await connection.commit()
    transactionStarted = false
    res.json({ id: positionId, managerId })
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback()
    next(error)
  } finally {
    connection?.release()
  }
})

app.post('/api/change-requests', auth.requireAuth, auth.requireRole('admin', 'editor'), auth.requireCsrf, async (req, res, next) => {
  const { type, title, reason, effectiveDate } = req.body || {}
  const requestTitle = typeof title === 'string' ? title.trim() : ''
  const requestType = typeof type === 'string' && type.length <= 60 ? type : 'structural_change'
  const requestReason = reason == null || reason === ''
    ? null
    : typeof reason === 'string' && reason.length <= 5000 ? reason : undefined
  const requestDate = effectiveDate == null || effectiveDate === ''
    ? null
    : validDate(effectiveDate)
      ? effectiveDate : undefined
  if (!requestTitle || requestTitle.length > 200 || requestReason === undefined || requestDate === undefined) {
    return res.status(400).json({ error: 'Provide a title (up to 200 characters), a reason (up to 5000 characters), and a valid effective date.' })
  }
  try {
    const id = randomUUID()
    await db.execute(
      `INSERT INTO change_requests
       (id, tenant_id, request_type, title, reason, effective_date, requested_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, req.auth.tenantId, requestType, requestTitle, requestReason, requestDate, req.auth.email],
    )
    res.status(201).json({ id, status: 'draft', title: requestTitle })
  } catch (error) {
    next(error)
  }
})

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' })
})

// Serve the built website from the same address as the API. In development Vite does this instead.
const websiteDir = fileURLToPath(new URL('../dist', import.meta.url))
if (existsSync(websiteDir)) {
  app.use('/assets', express.static(`${websiteDir}/assets`, { immutable: true, maxAge: '1y', fallthrough: false }))
  app.use(express.static(websiteDir, { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }))
  app.get('/{*path}', (_req, res) => {
    res.sendFile('index.html', { root: websiteDir, headers: { 'Cache-Control': 'no-cache' } })
  })
}

app.use((error, _req, res, _next) => {
  if (error.status === 404) return res.status(404).json({ error: 'Not found.' })
  console.error('API request failed:', error.message)
  res.status(500).json({ error: 'The request could not be completed. Check the API and database logs.' })
})

app.listen(port, () => console.log(`Organogram API listening on http://localhost:${port}`))
