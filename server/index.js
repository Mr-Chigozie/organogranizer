import 'dotenv/config'
import cors from 'cors'
import express from 'express'
import mysql from 'mysql2/promise'
import { randomUUID } from 'node:crypto'

const app = express()
const port = Number(process.env.PORT || 4000)
const tenantId = process.env.TENANT_ID || '11111111-1111-4111-8111-111111111111'
const colorsByUnit = {
  'Executive Office': 'violet',
  Operations: 'blue',
  Sales: 'orange',
  Finance: 'pink',
  Procurement: 'empty',
}

app.use(cors())
app.use(express.json({ limit: '100kb' }))

const db = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'organogram_engine',
  waitForConnections: true,
  connectionLimit: 10,
})

app.get('/api/health', async (_req, res) => {
  try {
    await db.query('SELECT 1')
    res.json({ status: 'ok', database: 'connected' })
  } catch (error) {
    console.error('Database health check failed:', error.message)
    res.status(503).json({ status: 'error', database: 'unavailable' })
  }
})

app.get('/api/org-chart', async (_req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT p.id, p.title, u.name AS unit,
              COALESCE(e.name, 'Vacant position') AS name,
              e.id AS employee_id, r.manager_position_id
       FROM positions p
       JOIN org_units u ON u.id = p.org_unit_id AND u.tenant_id = p.tenant_id
       LEFT JOIN reporting_relationships r
         ON r.position_id = p.id AND r.type = 'primary' AND r.effective_to IS NULL
       LEFT JOIN position_assignments a
         ON a.position_id = p.id AND a.assignment_type = 'primary' AND a.effective_to IS NULL
       LEFT JOIN employees e ON e.id = a.employee_id AND e.status = 'active'
       WHERE p.tenant_id = ? AND p.status = 'active'
       ORDER BY p.created_at, p.title`,
      [tenantId],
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

app.get('/api/dashboard', async (_req, res, next) => {
  try {
    const [[counts]] = await db.execute(
      `SELECT
         (SELECT COUNT(DISTINCT a.employee_id) FROM position_assignments a JOIN positions p ON p.id = a.position_id
          WHERE a.tenant_id = ? AND a.effective_to IS NULL AND p.status = 'active') AS headcount,
         (SELECT COUNT(*) FROM org_units WHERE tenant_id = ? AND status = 'active') AS activeUnits,
         (SELECT COUNT(*) FROM positions p WHERE p.tenant_id = ? AND p.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM position_assignments a WHERE a.position_id = p.id AND a.effective_to IS NULL)) AS vacancies,
         (SELECT COUNT(*) FROM change_requests WHERE tenant_id = ? AND status IN ('draft', 'submitted')) AS pendingRequests`,
      [tenantId, tenantId, tenantId, tenantId],
    )
    res.json(counts)
  } catch (error) {
    next(error)
  }
})

app.post('/api/positions', async (req, res, next) => {
  const title = req.body.title?.trim()
  const unit = req.body.unit?.trim()
  const managerTitle = req.body.managerTitle?.trim() || 'Chief Operating Officer'
  if (!title || !unit || title.length > 150 || unit.length > 150) {
    return res.status(400).json({ error: 'A position title and department (up to 150 characters each) are required.' })
  }
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [units] = await connection.execute(
      'SELECT id FROM org_units WHERE tenant_id = ? AND name = ? AND status = ? LIMIT 1',
      [tenantId, unit, 'active'],
    )
    if (!units.length) {
      await connection.rollback()
      return res.status(400).json({ error: `Department "${unit}" was not found in this organisation.` })
    }
    const [managers] = await connection.execute(
      'SELECT id FROM positions WHERE tenant_id = ? AND title = ? AND status = ? LIMIT 1',
      [tenantId, managerTitle, 'active'],
    )
    if (!managers.length) {
      await connection.rollback()
      return res.status(400).json({ error: `Manager position "${managerTitle}" was not found.` })
    }
    const id = randomUUID()
    await connection.execute(
      'INSERT INTO positions (id, tenant_id, org_unit_id, title, status) VALUES (?, ?, ?, ?, ?)',
      [id, tenantId, units[0].id, title, 'active'],
    )
    await connection.execute(
      `INSERT INTO reporting_relationships
       (id, tenant_id, position_id, manager_position_id, type, effective_from)
       VALUES (?, ?, ?, ?, 'primary', CURRENT_DATE)`,
      [randomUUID(), tenantId, id, managers[0].id],
    )
    await connection.execute(
      'INSERT INTO audit_events (id, tenant_id, actor, action, entity_type, entity_id, reason) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [randomUUID(), tenantId, 'Jordan Davis', 'position.created', 'position', id, 'Created from the organisation dashboard'],
    )
    await connection.commit()
    res.status(201).json({
      id, title, unit, name: 'Vacant position', initials: '+',
      color: colorsByUnit[unit] || 'teal', vacant: true, reports: [],
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
})

app.post('/api/change-requests', async (req, res, next) => {
  const { type, title, reason, effectiveDate } = req.body
  if (!title?.trim() || title.trim().length > 200) {
    return res.status(400).json({ error: 'A change request title (up to 200 characters) is required.' })
  }
  try {
    const id = randomUUID()
    await db.execute(
      `INSERT INTO change_requests
       (id, tenant_id, request_type, title, reason, effective_date, requested_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, tenantId, type || 'structural_change', title.trim(), reason || null, effectiveDate || null, 'Jordan Davis'],
    )
    res.status(201).json({ id, status: 'draft', title: title.trim() })
  } catch (error) {
    next(error)
  }
})

app.use((error, _req, res, _next) => {
  console.error('API request failed:', error.message)
  res.status(500).json({ error: 'The request could not be completed. Check the API and database logs.' })
})

app.listen(port, () => console.log(`Organogram API listening on http://localhost:${port}`))
