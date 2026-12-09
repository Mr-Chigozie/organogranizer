import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import express from 'express'
import rateLimit from 'express-rate-limit'

const scryptAsync = promisify(scrypt)
const sessionCookie = 'organogram_session'
const sessionDurationMs = 7 * 24 * 60 * 60 * 1000
const passwordMinLength = 12

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const leftBuffer = Buffer.from(left || '')
  const rightBuffer = Buffer.from(right || '')
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

function readCookie(req, name) {
  const cookies = req.headers.cookie?.split(';') || []
  const cookie = cookies.find((part) => part.trim().startsWith(`${name}=`))
  return cookie ? cookie.trim().slice(name.length + 1) : ''
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function validEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex')
  const derived = await scryptAsync(password, salt, 64)
  return `${salt}:${derived.toString('hex')}`
}

async function verifyPassword(password, savedHash) {
  const [salt, expectedHex] = savedHash.split(':')
  if (!salt || !expectedHex) return false
  const expected = Buffer.from(expectedHex, 'hex')
  const actual = await scryptAsync(password, salt, expected.length)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    tenantName: row.tenant_name,
  }
}

export function createAuth({ db, tenantId, allowedOrigins, bootstrapToken, appBaseUrl, production }) {
  const router = express.Router()
  const allowedOriginSet = new Set(allowedOrigins)
  const dummyHash = passwordHash(randomBytes(32).toString('hex'))
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  })
  const setupLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  })
  const invitationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  })
  if (bootstrapToken && bootstrapToken.length < 32) {
    throw new Error('BOOTSTRAP_TOKEN must contain at least 32 characters.')
  }

  function originAllowed(req) {
    const origin = req.get('origin')
    return !origin || allowedOriginSet.has(origin)
  }

  async function loadSession(req) {
    const token = readCookie(req, sessionCookie)
    if (!/^[a-f0-9]{64}$/.test(token)) return null
    const [rows] = await db.execute(
      `SELECT s.id AS session_id, s.csrf_token, u.id, u.email, u.role, t.name AS tenant_name
       FROM auth_sessions s
       JOIN auth_users u ON u.id = s.user_id AND u.tenant_id = ?
       JOIN tenants t ON t.id = u.tenant_id
       WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active'
       LIMIT 1`,
      [tenantId, hashToken(token)],
    )
    return rows[0] || null
  }

  async function createSession(res, user) {
    const token = randomBytes(32).toString('hex')
    const csrfToken = randomBytes(32).toString('hex')
    await db.execute(
      `INSERT INTO auth_sessions (id, user_id, token_hash, csrf_token, expires_at)
       VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
      [randomUUID(), user.id, hashToken(token), csrfToken],
    )
    res.cookie(sessionCookie, token, {
      httpOnly: true,
      secure: production,
      sameSite: 'lax',
      path: '/',
      maxAge: sessionDurationMs,
    })
    return { ...publicUser(user), csrfToken }
  }

  async function requireAuth(req, res, next) {
    try {
      const session = await loadSession(req)
      if (!session) return res.status(401).json({ error: 'Please sign in to continue.' })
      req.auth = {
        ...publicUser(session),
        sessionId: session.session_id,
        csrfToken: session.csrf_token,
        tenantId,
      }
      next()
    } catch (error) {
      next(error)
    }
  }

  function requireRole(...roles) {
    return (req, res, next) => {
      if (!req.auth || !roles.includes(req.auth.role)) {
        return res.status(403).json({ error: 'You do not have permission to perform this action.' })
      }
      next()
    }
  }

  function requireCsrf(req, res, next) {
    if (!originAllowed(req)) return res.status(403).json({ error: 'Request origin is not allowed.' })
    if (!safeEqual(req.get('x-csrf-token'), req.auth?.csrfToken)) {
      return res.status(403).json({ error: 'Request verification failed. Refresh and try again.' })
    }
    next()
  }

  router.get('/session', async (req, res, next) => {
    try {
      const session = await loadSession(req)
      const [[{ userCount }]] = await db.execute(
        'SELECT COUNT(*) AS userCount FROM auth_users WHERE tenant_id = ?',
        [tenantId],
      )
      res.json({
        setupRequired: Number(userCount) === 0,
        setupEnabled: Number(userCount) === 0 && Boolean(bootstrapToken),
        user: session ? publicUser(session) : null,
        csrfToken: session?.csrf_token || null,
      })
    } catch (error) {
      next(error)
    }
  })

  router.post('/setup', setupLimiter, async (req, res, next) => {
    if (!originAllowed(req)) return res.status(403).json({ error: 'Request origin is not allowed.' })
    if (!bootstrapToken) return res.status(503).json({ error: 'Initial account setup is not enabled.' })
    if (!safeEqual(req.body?.setupToken, bootstrapToken)) {
      return res.status(403).json({ error: 'The setup token is invalid.' })
    }
    const email = normalizeEmail(req.body?.email)
    const password = req.body?.password
    if (!validEmail(email) || typeof password !== 'string' || password.length < passwordMinLength || password.length > 128) {
      return res.status(400).json({ error: `Enter a valid email and a password of at least ${passwordMinLength} characters.` })
    }

    const connection = await db.getConnection()
    let transactionStarted = false
    try {
      await connection.beginTransaction()
      transactionStarted = true
      const [tenants] = await connection.execute('SELECT id, name FROM tenants WHERE id = ? FOR UPDATE', [tenantId])
      if (!tenants.length) {
        await connection.rollback()
        transactionStarted = false
        return res.status(503).json({ error: 'The configured organisation was not found in the database.' })
      }
      const [users] = await connection.execute(
        'SELECT id FROM auth_users WHERE tenant_id = ? LIMIT 1',
        [tenantId],
      )
      if (users.length) {
        await connection.rollback()
        transactionStarted = false
        return res.status(409).json({ error: 'Initial account setup has already been completed.' })
      }
      const id = randomUUID()
      await connection.execute(
        `INSERT INTO auth_users (id, tenant_id, email, password_hash, role)
         VALUES (?, ?, ?, ?, 'admin')`,
        [id, tenantId, email, await passwordHash(password)],
      )
      await connection.commit()
      transactionStarted = false
      const user = await createSession(res, { id, email, role: 'admin', tenant_name: tenants[0].name })
      res.status(201).json({ user: { id: user.id, email: user.email, role: user.role, tenantName: user.tenantName }, csrfToken: user.csrfToken })
    } catch (error) {
      if (transactionStarted) await connection.rollback()
      next(error)
    } finally {
      connection.release()
    }
  })

  router.post('/login', loginLimiter, async (req, res, next) => {
    if (!originAllowed(req)) return res.status(403).json({ error: 'Request origin is not allowed.' })
    const email = normalizeEmail(req.body?.email)
    const password = req.body?.password
    if (!validEmail(email) || typeof password !== 'string' || password.length > 128) {
      return res.status(400).json({ error: 'Enter a valid email and password.' })
    }
    try {
      const [users] = await db.execute(
        `SELECT u.id, u.email, u.password_hash, u.role, t.name AS tenant_name
         FROM auth_users u JOIN tenants t ON t.id = u.tenant_id
         WHERE u.tenant_id = ? AND u.email = ? AND u.status = 'active'
         LIMIT 1`,
        [tenantId, email],
      )
      const user = users[0]
      const matches = await verifyPassword(password, user?.password_hash || await dummyHash)
      if (!user || !matches) return res.status(401).json({ error: 'Email or password is incorrect.' })
      const sessionUser = await createSession(res, user)
      res.json({
        user: { id: sessionUser.id, email: sessionUser.email, role: sessionUser.role, tenantName: sessionUser.tenantName },
        csrfToken: sessionUser.csrfToken,
      })
    } catch (error) {
      next(error)
    }
  })

  router.post('/logout', requireAuth, requireCsrf, async (req, res, next) => {
    try {
      await db.execute('DELETE FROM auth_sessions WHERE id = ?', [req.auth.sessionId])
      res.clearCookie(sessionCookie, {
        httpOnly: true,
        secure: production,
        sameSite: 'lax',
        path: '/',
      })
      res.status(204).end()
    } catch (error) {
      next(error)
    }
  })

  router.get('/invitations/:token', invitationLimiter, async (req, res, next) => {
    try {
      const token = req.params.token
      if (!/^[a-f0-9]{64}$/.test(token)) return res.status(404).json({ error: 'Invitation not found or expired.' })
      const [invitations] = await db.execute(
        `SELECT email, role FROM auth_invitations
         WHERE tenant_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()
         LIMIT 1`,
        [tenantId, hashToken(token)],
      )
      if (!invitations.length) return res.status(404).json({ error: 'Invitation not found or expired.' })
      res.json(invitations[0])
    } catch (error) {
      next(error)
    }
  })

  router.post('/invitations/accept', invitationLimiter, async (req, res, next) => {
    if (!originAllowed(req)) return res.status(403).json({ error: 'Request origin is not allowed.' })
    const token = req.body?.token
    const password = req.body?.password
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)
      || typeof password !== 'string' || password.length < passwordMinLength || password.length > 128) {
      return res.status(400).json({ error: `Use a valid invitation and a password of at least ${passwordMinLength} characters.` })
    }
    const connection = await db.getConnection()
    let transactionStarted = false
    try {
      await connection.beginTransaction()
      transactionStarted = true
      const [invitations] = await connection.execute(
        `SELECT id, email, role FROM auth_invitations
         WHERE tenant_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()
         FOR UPDATE`,
        [tenantId, hashToken(token)],
      )
      const invitation = invitations[0]
      if (!invitation) {
        await connection.rollback()
        transactionStarted = false
        return res.status(404).json({ error: 'Invitation not found or expired.' })
      }
      const id = randomUUID()
      await connection.execute(
        'INSERT INTO auth_users (id, tenant_id, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [id, tenantId, invitation.email, await passwordHash(password), invitation.role],
      )
      await connection.execute(
        'UPDATE auth_invitations SET used_at = UTC_TIMESTAMP() WHERE id = ?',
        [invitation.id],
      )
      await connection.commit()
      transactionStarted = false
      res.status(201).json({ message: 'Account created. You can now sign in.' })
    } catch (error) {
      if (transactionStarted) await connection.rollback()
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'An account already exists for this invitation.' })
      next(error)
    } finally {
      connection.release()
    }
  })

  router.get('/users', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      const [users] = await db.execute(
        `SELECT id, email, role, status, created_at
         FROM auth_users WHERE tenant_id = ? ORDER BY created_at`,
        [tenantId],
      )
      res.json(users)
    } catch (error) {
      next(error)
    }
  })

  router.post('/invitations', requireAuth, requireRole('admin'), requireCsrf, async (req, res, next) => {
    const email = normalizeEmail(req.body?.email)
    const role = req.body?.role
    if (!validEmail(email) || !['admin', 'editor', 'viewer'].includes(role)) {
      return res.status(400).json({ error: 'Enter a valid email and role.' })
    }
    let invitationBaseUrl
    try {
      invitationBaseUrl = new URL(appBaseUrl || req.get('origin'))
    } catch {
      return res.status(500).json({ error: 'Configure APP_BASE_URL with the public application URL before creating invitations.' })
    }
    if ((production && invitationBaseUrl.protocol !== 'https:')
      || (allowedOriginSet.size && !allowedOriginSet.has(invitationBaseUrl.origin))) {
      return res.status(500).json({ error: 'Configure APP_BASE_URL with the public application URL before creating invitations.' })
    }
    try {
      const [existing] = await db.execute(
        'SELECT id FROM auth_users WHERE tenant_id = ? AND email = ? LIMIT 1',
        [tenantId, email],
      )
      if (existing.length) return res.status(409).json({ error: 'An account already exists for this email.' })
      const token = randomBytes(32).toString('hex')
      await db.execute(
        `INSERT INTO auth_invitations (id, tenant_id, email, role, token_hash, created_by, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 48 HOUR))`,
        [randomUUID(), tenantId, email, role, hashToken(token), req.auth.id],
      )
      res.status(201).json({ invitationUrl: `${invitationBaseUrl.origin}/?invite=${token}` })
    } catch (error) {
      next(error)
    }
  })

  return { router, requireAuth, requireRole, requireCsrf }
}
