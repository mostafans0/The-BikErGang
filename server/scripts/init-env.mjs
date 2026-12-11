// Creates server/.env from .env.example with a freshly generated JWT secret.
// Run once after cloning:  npm run init-env
// Never overwrites an existing .env, and never prints the secret.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, '.env')
if (existsSync(target)) {
  console.log('.env already exists — left unchanged.')
  process.exit(0)
}
const example = readFileSync(path.join(root, '.env.example'), 'utf8')
const secret = randomBytes(48).toString('base64url')
const dbPassword = randomBytes(18).toString('base64url')
writeFileSync(
  target,
  example
    .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`)
    .replace(/^EMBEDDED_PG_PASSWORD=.*$/m, `EMBEDDED_PG_PASSWORD=${dbPassword}`)
    .replace(/^DEMO_PASSWORD=.*$/m, `DEMO_PASSWORD=${randomBytes(9).toString('base64url')}`),
)
console.log('Created server/.env with a new random JWT_SECRET, database password and DEMO_PASSWORD.')
