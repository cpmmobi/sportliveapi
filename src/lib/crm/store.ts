import fs from 'fs'
import path from 'path'
import { Pool } from '@neondatabase/serverless'
import type { Lead } from './types'

interface Db {
  leads: Lead[]
}

const STORE_ID = 'default'

function databaseUrl() {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    ''
  ).trim()
}

export function crmStoreUsesDatabase() {
  return Boolean(databaseUrl())
}

export function crmStoreEphemeral() {
  return process.env.VERCEL === '1' && !crmStoreUsesDatabase()
}

function filePath() {
  if (crmStoreEphemeral()) return path.join('/tmp', 'crm-leads.json')
  return path.join(process.cwd(), 'data', 'crm-leads.json')
}

function readFileDb(): Db {
  try {
    const data = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Db
    return Array.isArray(data.leads) ? data : { leads: [] }
  } catch {
    return { leads: [] }
  }
}

function writeFileDb(db: Db) {
  const file = filePath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(db))
  fs.renameSync(tmp, file)
}

let pool: Pool | null = null
let poolUrl = ''

function getPool() {
  const url = databaseUrl()
  if (!pool || poolUrl !== url) {
    pool = new Pool({ connectionString: url })
    poolUrl = url
  }
  return pool
}

function asDb(value: unknown): Db {
  if (value && typeof value === 'object' && Array.isArray((value as Db).leads)) {
    return { leads: (value as Db).leads }
  }
  return { leads: [] }
}

async function ensureSchema(client: { query: (sql: string, params?: unknown[]) => Promise<unknown> }) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS crm_store (
      id text PRIMARY KEY,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `)
}

async function readPgDb(): Promise<Db> {
  const client = await getPool().connect()
  try {
    await ensureSchema(client)
    const result = await client.query('SELECT data FROM crm_store WHERE id = $1', [STORE_ID])
    return asDb(result.rows[0]?.data)
  } finally {
    client.release()
  }
}

async function withPgLeads<T>(fn: (leads: Lead[]) => T, writeBack: boolean): Promise<T> {
  if (!writeBack) {
    const db = await readPgDb()
    return fn(db.leads)
  }

  const client = await getPool().connect()
  try {
    await ensureSchema(client)
    await client.query('BEGIN')
    await client.query(
      `INSERT INTO crm_store (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING`,
      [STORE_ID, JSON.stringify({ leads: [] })]
    )
    const locked = await client.query('SELECT data FROM crm_store WHERE id = $1 FOR UPDATE', [STORE_ID])
    const db = asDb(locked.rows[0]?.data)
    const result = fn(db.leads)
    await client.query('UPDATE crm_store SET data = $2::jsonb, updated_at = now() WHERE id = $1', [
      STORE_ID,
      JSON.stringify({ leads: db.leads }),
    ])
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Keep the original error.
    }
    throw error
  } finally {
    client.release()
  }
}

let chain: Promise<unknown> = Promise.resolve()

export function withLeads<T>(fn: (leads: Lead[]) => T, writeBack = true): Promise<T> {
  const run = chain.then(async () => {
    if (crmStoreUsesDatabase()) return withPgLeads(fn, writeBack)
    const db = readFileDb()
    const result = fn(db.leads)
    if (writeBack) writeFileDb(db)
    return result
  })
  chain = run.then(
    () => undefined,
    () => undefined
  )
  return run
}
