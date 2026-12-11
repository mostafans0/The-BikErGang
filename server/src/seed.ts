// Creates safe DEMO accounts with a little sample data, for the live
// demonstration:   npm run seed
//
//   rider@example.test   — two motorcycles and one saved outfit
//   second@example.test  — one motorcycle (used to show ownership: this account
//                          cannot see or change the first account's records)
//
// The accounts use the reserved `.test` domain (they can never be real
// mailboxes). Their password comes from DEMO_PASSWORD in server/.env — it is
// never hard-coded here and never printed. Safe to run repeatedly.
import bcrypt from 'bcryptjs'
import { loadConfig } from './config.ts'
import { openDb } from './db.ts'
import { resolveItems, scoreOutfit } from './outfitRules.ts'

const DEMO = [
  {
    name: 'Demo Rider',
    email: 'rider@example.test',
    bikes: [
      { year: 2023, make: 'Yamaha', model: 'MT-07', category: 'Naked', engine_cc: 689, is_active: true },
      { year: 2021, make: 'Honda', model: 'CB500X', category: 'Adventure', engine_cc: 471, is_active: false },
    ],
    outfit: {
      name: 'Weekend ride',
      m: { heightCm: 180, chestCm: 100, waistCm: 86, hipCm: 98 },
      items: [
        { slot: 'jacket', productSlug: 'agv-horizon-leather-jacket', colorName: 'Navy', size: 'M' },
        { slot: 'pants', productSlug: 'agv-apex-riding-trouser', colorName: 'Black/Red', size: 'M' },
        { slot: 'boots', productSlug: 'tcx-nomad-touring-boot', colorName: 'Grey', size: '43' },
      ],
    },
  },
  {
    name: 'Second Rider',
    email: 'second@example.test',
    bikes: [{ year: 2019, make: 'Kawasaki', model: 'Z650', category: 'Naked', engine_cc: 649, is_active: true }],
    outfit: null,
  },
] as const

async function main() {
  const password = process.env.DEMO_PASSWORD
  if (!password || password.length < 8 || password.startsWith('replace-')) {
    throw new Error('Set DEMO_PASSWORD (8+ characters) in server/.env before seeding. `npm run init-env` creates one for a new .env.')
  }
  const cfg = loadConfig()
  const db = await openDb(cfg)
  try {
    const hash = await bcrypt.hash(password, cfg.BCRYPT_ROUNDS)
    for (const d of DEMO) {
      // Create the account, or reset its password if it already exists.
      const { rows } = await db.pool.query<{ id: string }>(
        `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, name = EXCLUDED.name
         RETURNING id`,
        [d.email, d.name, hash],
      )
      const userId = rows[0].id
      for (const b of d.bikes) {
        await db.pool.query(
          `INSERT INTO motorcycles (user_id, year, make, model, category, engine_cc, is_active)
           SELECT $1, $2, $3, $4, $5, $6, $7 AND NOT EXISTS (SELECT 1 FROM motorcycles WHERE user_id = $1 AND is_active)
           ON CONFLICT DO NOTHING`,
          [userId, b.year, b.make, b.model, b.category, b.engine_cc, b.is_active],
        )
      }
      if (d.outfit) {
        const items = resolveItems(d.outfit.items as never)
        const a = scoreOutfit(d.outfit.m, items)
        // The outfit and its items go in together or not at all.
        const client = await db.pool.connect()
        try {
          await client.query('BEGIN')
          const { rows: o } = await client.query<{ id: string }>(
            `INSERT INTO outfits (user_id, name, height_cm, chest_cm, waist_cm, hip_cm, fit_score, look_score, overall_score, grade)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT DO NOTHING RETURNING id`,
            [userId, d.outfit.name, d.outfit.m.heightCm, d.outfit.m.chestCm, d.outfit.m.waistCm, d.outfit.m.hipCm, a.fitScore, a.lookScore, a.overall, a.grade],
          )
          if (o[0]) {
            for (const it of items) {
              await client.query('INSERT INTO outfit_items (outfit_id, slot, product_slug, color_name, size) VALUES ($1, $2, $3, $4, $5)', [o[0].id, it.slot, it.productSlug, it.colorName, it.size])
            }
          }
          await client.query('COMMIT')
        } catch (err) {
          await client.query('ROLLBACK')
          throw err
        } finally {
          client.release()
        }
      }
      console.log(`seeded ${d.email}`)
    }
    console.log('Done. Sign in with either account and the DEMO_PASSWORD from server/.env.')
  } finally {
    await db.close()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
