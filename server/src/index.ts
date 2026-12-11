// Entry point: load config → open the database (and run the schema) → listen.
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { openDb } from './db.ts'

// Everything is closed by the time this runs, so let Node end on its own (which
// lets the database library's exit hooks finish quietly). The timer is only a
// safety net in case some handle is still open.
function exit(code: number) {
  process.exitCode = code
  setTimeout(() => process.exit(code), 1500).unref()
}

async function main() {
  const cfg = loadConfig()
  const db = await openDb(cfg)
  const app = createApp(cfg, db.pool)
  const server = app.listen(cfg.PORT, (err?: Error) => {
    // Express 5 reports listen failures (e.g. the port is already in use) here.
    if (err) {
      console.error(`Could not listen on port ${cfg.PORT}: ${err.message}`)
      void db.close().catch(() => {}).finally(() => exit(1))
      return
    }
    console.log(JSON.stringify({
      level: 'info',
      msg: 'api listening',
      port: cfg.PORT,
      database: cfg.DATABASE_URL ? 'DATABASE_URL' : `embedded PostgreSQL on port ${cfg.EMBEDDED_PG_PORT}`,
      frontendOrigin: cfg.FRONTEND_ORIGIN,
    }))
  })

  // Shut down cleanly so the embedded PostgreSQL server is not left running.
  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    server.close()
    await db.close().catch(() => {})
    exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((err) => {
  // Startup failures (bad config, database unreachable): message only.
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
