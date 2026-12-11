// Read-only look at the database rows of ONE account, for the live demo
// ("show me it is really in PostgreSQL"):
//
//   npm run db:peek -- rider@example.test
//
// Connects with DATABASE_URL, or to the embedded PostgreSQL that `npm start`
// runs (127.0.0.1:EMBEDDED_PG_PORT) — so start the API first. Only SELECTs are
// run. The password hash and token version are never selected or printed, and
// no connection string or password is printed.
import 'dotenv/config'
import pg from 'pg'

const email = (process.argv[2] ?? '').trim().toLowerCase()
if (!email) {
  console.error('Usage: npm run db:peek -- <e-mail of an account>')
  process.exit(2)
}
const env = process.env
const connectionString = env.DATABASE_URL ||
  `postgres://postgres:${encodeURIComponent(env.EMBEDDED_PG_PASSWORD ?? 'local-dev-only')}@127.0.0.1:${env.EMBEDDED_PG_PORT ?? 54329}/bikergang`

const client = new pg.Client({ connectionString })
try {
  await client.connect()
} catch (err) {
  console.error(`Could not connect to the database (${err.code ?? err.message}). Is the API running (npm start)?`)
  process.exit(1)
}
try {
  const { rows: users } = await client.query('SELECT id, email, name, created_at FROM users WHERE email = $1', [email])
  if (!users[0]) {
    console.log(`No account with e-mail ${email}.`)
  } else {
    const id = users[0].id
    console.log('users');
    console.table(users)
    const show = async (title, sql) => {
      const { rows } = await client.query(sql, [id])
      console.log(`${title} (${rows.length} row${rows.length === 1 ? '' : 's'})`)
      if (rows.length) console.table(rows)
    }
    await show('motorcycles', 'SELECT id, year, make, model, category, engine_cc, is_active FROM motorcycles WHERE user_id = $1 ORDER BY created_at')
    await show('outfits', 'SELECT id, name, height_cm, chest_cm, waist_cm, hip_cm, fit_score, look_score, overall_score, grade, updated_at FROM outfits WHERE user_id = $1 ORDER BY created_at')
    await show('outfit_items', `SELECT i.outfit_id, i.slot, i.product_slug, i.color_name, i.size FROM outfit_items i JOIN outfits o ON o.id = i.outfit_id WHERE o.user_id = $1 ORDER BY i.outfit_id, i.slot`)
    await show('cart_items', 'SELECT id, product_slug, color, size, quantity, updated_at FROM cart_items WHERE user_id = $1 ORDER BY created_at')
  }
} finally {
  await client.end()
}
