import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createAuth } from './auth.js'

test('workspace writes require a session, an editor role, and a CSRF token', async (t) => {
  let role = 'viewer'
  const csrfToken = 'c'.repeat(64)
  const db = {
    async execute(query) {
      if (query.includes('FROM auth_sessions')) {
        return [[{
          session_id: 'session-id',
          csrf_token: csrfToken,
          id: 'user-id',
          email: 'member@example.com',
          role,
          tenant_name: 'Example Group',
        }]]
      }
      return [[]]
    },
  }
  const auth = createAuth({
    db,
    tenantId: 'tenant-id',
    allowedOrigins: ['https://app.example.com'],
    bootstrapToken: '',
    appBaseUrl: 'https://app.example.com',
    production: true,
  })
  const app = express()
  app.use('/api/auth', auth.router)
  app.post('/write', auth.requireAuth, auth.requireRole('admin', 'editor'), auth.requireCsrf, (_req, res) => {
    res.status(204).end()
  })
  const server = app.listen(0)
  t.after(() => new Promise((resolve) => server.close(resolve)))
  await new Promise((resolve) => server.once('listening', resolve))
  const url = `http://127.0.0.1:${server.address().port}/write`
  const cookie = `organogram_session=${'a'.repeat(64)}`

  const anonymousResponse = await fetch(url, { method: 'POST' })
  assert.equal(anonymousResponse.status, 401)

  const viewerResponse = await fetch(url, {
    method: 'POST',
    headers: { cookie, 'x-csrf-token': csrfToken },
  })
  assert.equal(viewerResponse.status, 403)

  role = 'editor'
  const missingCsrfResponse = await fetch(url, {
    method: 'POST',
    headers: { cookie },
  })
  assert.equal(missingCsrfResponse.status, 403)

  const editorResponse = await fetch(url, {
    method: 'POST',
    headers: { cookie, 'x-csrf-token': csrfToken, origin: 'https://app.example.com' },
  })
  assert.equal(editorResponse.status, 204)

  const disallowedOriginResponse = await fetch(url, {
    method: 'POST',
    headers: { cookie, 'x-csrf-token': csrfToken, origin: 'https://attacker.example' },
  })
  assert.equal(disallowedOriginResponse.status, 403)
})

test('bootstrap token creates the first admin once and sets a secure session cookie', async (t) => {
  const setupToken = 'a'.repeat(48)
  const users = []
  const db = {
    async execute(query) {
      if (query.startsWith('INSERT INTO auth_sessions')) return [{ affectedRows: 1 }]
      throw new Error(`Unexpected pool query: ${query}`)
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        async execute(query, values) {
          if (query.includes('FROM tenants')) return [[{ id: values[0], name: 'Example Group' }]]
          if (query.includes('FROM auth_users')) return [users.map(({ id }) => ({ id }))]
          if (query.startsWith('INSERT INTO auth_users')) {
            users.push({ id: values[0], email: values[2], role: 'admin' })
            return [{ affectedRows: 1 }]
          }
          throw new Error(`Unexpected connection query: ${query}`)
        },
      }
    },
  }
  const auth = createAuth({
    db,
    tenantId: 'tenant-id',
    allowedOrigins: ['https://app.example.com'],
    bootstrapToken: setupToken,
    appBaseUrl: 'https://app.example.com',
    production: true,
  })
  const app = express()
  app.use(express.json())
  app.use('/api/auth', auth.router)
  const server = app.listen(0)
  t.after(() => new Promise((resolve) => server.close(resolve)))
  await new Promise((resolve) => server.once('listening', resolve))
  const url = `http://127.0.0.1:${server.address().port}/api/auth/setup`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://app.example.com' },
    body: JSON.stringify({ setupToken, email: 'admin@example.com', password: 'a secure password' }),
  })
  assert.equal(response.status, 201)
  assert.equal((await response.json()).user.role, 'admin')
  assert.match(response.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/)

  const repeatedSetup = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://app.example.com' },
    body: JSON.stringify({ setupToken, email: 'other@example.com', password: 'another secure password' }),
  })
  assert.equal(repeatedSetup.status, 409)
})
