// Database access: one pg connection pool, the schema migration, and (when no
// DATABASE_URL is configured) a local embedded PostgreSQL server.
//
// Every query in this codebase goes through `pool.query(text, params)` with
// $1, $2 … placeholders — values are never concatenated into SQL.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import type { Config } from './config.ts'

const here = path.dirname(fileURLToPath(import.meta.url))

export type Db = {
  pool: pg.Pool
  /** Stop the pool (and the embedded server, if we started one). */
  close: () => Promise<void>
}

const DB_NAME = 'bikergang'

export async function openDb(cfg: Config): Promise<Db> {
  let stopEmbedded: (() => Promise<void>) | null = null
  let connectionString = cfg.DATABASE_URL

  if (!connectionString) {
    // Local development / demo: a real PostgreSQL server from the
    // `embedded-postgres` package. Its data directory lives on disk, so records
    // persist across server restarts.
    const { default: EmbeddedPostgres } = await import('embedded-postgres')
    const dir = path.resolve(here, '..', cfg.EMBEDDED_PG_DIR)
    const server = new EmbeddedPostgres({
      databaseDir: dir,
      user: 'postgres',
      password: cfg.EMBEDDED_PG_PASSWORD,
      port: cfg.EMBEDDED_PG_PORT,
      persistent: true,
      // UTF-8 everywhere (Windows would otherwise default to WIN1252 and reject
      // names with accents or non-Latin characters).
      initdbFlags: ['--encoding=UTF8', '--locale=C'],
      onLog: () => {},
      onError: () => {},
    })
    if (!existsSync(path.join(dir, 'PG_VERSION'))) await server.initialise()
    await server.start()
    const admin = `postgres://postgres:${encodeURIComponent(cfg.EMBEDDED_PG_PASSWORD)}@127.0.0.1:${cfg.EMBEDDED_PG_PORT}/postgres`
    try {
      // Create the application database if it is not there yet. Checked on
      // every start (not only the first), so a run interrupted between
      // "initialise" and "create database" repairs itself next time.
      await ensureDatabase(admin, DB_NAME)
    } catch (err) {
      await server.stop().catch(() => {})
      throw err
    }
    stopEmbedded = async () => {
      // Shut PostgreSQL down properly with its own `pg_ctl stop` (a clean, "fast"
      // shutdown that flushes and closes every backend). The package's stop()
      // force-kills the process tree instead, which on Windows can leave a child
      // process behind holding the data files — and is an unclean shutdown.
      try {
        await pgCtlStop(dir)
        // The server has exited; tell the wrapper there is nothing left to kill.
        ;(server as unknown as { process?: unknown }).process = undefined
      } catch {
        await server.stop()
      }
    }
    connectionString = `postgres://postgres:${encodeURIComponent(cfg.EMBEDDED_PG_PASSWORD)}@127.0.0.1:${cfg.EMBEDDED_PG_PORT}/${DB_NAME}`
  }

  const pool = new pg.Pool({ connectionString, max: 10 })
  // A pool-level error (e.g. the server went away) must not crash the process.
  pool.on('error', (err) => console.error(JSON.stringify({ level: 'error', msg: 'pg pool error', error: err.message })))

  try {
    await pool.query(readFileSync(path.join(here, 'schema.sql'), 'utf8'))
  } catch (err) {
    // Never leave an embedded server running behind a failed startup.
    await pool.end().catch(() => {})
    if (stopEmbedded) await stopEmbedded().catch(() => {})
    throw err
  }

  return {
    pool,
    close: async () => {
      await pool.end()
      if (stopEmbedded) await stopEmbedded()
    },
  }
}

/** Create database `name` unless it exists. The connection is always closed. */
async function ensureDatabase(adminUrl: string, name: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl })
  await client.connect()
  try {
    const { rows } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])
    // CREATE DATABASE cannot take a parameter; the name is a constant from this
    // file and is quoted as an identifier.
    if (rows.length === 0) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`)
  } finally {
    await client.end()
  }
}

/** `pg_ctl stop -m fast -w` for an embedded data directory. */
async function pgCtlStop(dataDir: string): Promise<void> {
  const platform = process.platform === 'win32' ? 'windows' : process.platform
  const binaries = (await import(`@embedded-postgres/${platform}-${process.arch}`)) as { pg_ctl: string }
  await new Promise<void>((resolve, reject) => {
    execFile(binaries.pg_ctl, ['stop', '-D', dataDir, '-m', 'fast', '-w', '-t', '20'], (err) => (err ? reject(err) : resolve()))
  })
}

/** PostgreSQL error codes we translate into friendly HTTP responses. */
export const PG_UNIQUE_VIOLATION = '23505'
export const PG_CHECK_VIOLATION = '23514'

export function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : undefined
}
export function pgConstraint(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'constraint' in err ? String((err as { constraint: unknown }).constraint) : undefined
}
