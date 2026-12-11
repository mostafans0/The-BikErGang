// Configuration comes ONLY from environment variables (see .env.example).
// Validated once at startup so a missing or weak secret fails fast with a clear
// message instead of surfacing later as a confusing runtime error.
import 'dotenv/config'
import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),

  // Signs the session JWTs. Must be long and random; never committed.
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters (run `npm run init-env`)')
    // the placeholder in .env.example is long enough to pass a length check
    .refine((s) => !s.startsWith('replace-'), 'JWT_SECRET is still the placeholder from .env.example (run `npm run init-env`)'),
  // How long a login lasts, in minutes.
  JWT_EXPIRES_MINUTES: z.coerce.number().int().min(5).max(60 * 24 * 7).default(120),

  // The ONE browser origin allowed to call this API with credentials.
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173'),

  // PostgreSQL. If DATABASE_URL is set it is used as-is (hosted Postgres).
  // Otherwise a local embedded PostgreSQL server is started (no install needed).
  DATABASE_URL: z.string().optional(),
  EMBEDDED_PG_PORT: z.coerce.number().int().default(54329),
  EMBEDDED_PG_DIR: z.string().default('.pgdata'),
  EMBEDDED_PG_PASSWORD: z.string().min(8).default('local-dev-only'),

  // bcrypt work factor (2^n rounds). 12 is a sound 2026 default; tests use 4.
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
})

export type Config = z.infer<typeof schema>

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    // Report WHICH variables are wrong, never their values.
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')
    throw new Error(`Invalid environment configuration:\n${problems}\nSee server/.env.example.`)
  }
  return parsed.data
}
