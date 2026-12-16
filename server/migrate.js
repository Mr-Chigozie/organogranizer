// Creates any missing tables from schema.sql. Safe to re-run: existing tables and rows are kept.
import 'dotenv/config'
import mysql from 'mysql2/promise'
import { readFile } from 'node:fs/promises'

const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
const db = await mysql.createConnection({
  host: process.env.DB_HOST || process.env.MYSQLHOST,
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
  user: process.env.DB_USER || process.env.MYSQLUSER,
  password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD,
  database: process.env.DB_NAME || process.env.MYSQLDATABASE,
  multipleStatements: true,
})
try {
  const tableNames = async () => (await db.query('SHOW TABLES'))[0].map((row) => Object.values(row)[0])
  const before = await tableNames()
  await db.query(schema)
  const created = (await tableNames()).filter((name) => !before.includes(name))
  console.log(`Tables before: ${before.join(', ') || 'none'}`)
  console.log(`Tables created: ${created.join(', ') || 'none'}`)
} finally {
  await db.end()
}
