// End-to-end API tests: a real Express app on a real (embedded) PostgreSQL
// server, exercised over HTTP exactly as the frontend does.
//
//   npm test
//
// Uses its own throw-away database directory (.pgdata-test) and safe test
// accounts on the reserved `.test` domain — never real users or real data.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import jwt from 'jsonwebtoken'
import { createApp } from '../src/app.ts'
import { loadConfig, type Config } from '../src/config.ts'
import { openDb, type Db } from '../src/db.ts'
import type { LogLine } from '../src/middleware/requestLogger.ts'
import { getProduct } from '../../src/data/catalog.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = '.pgdata-test'
const TEST_SECRET = 'test-secret-only-used-by-the-automated-tests-0123456789'

let cfg: Config
let db: Db
let base = ''
let server: ReturnType<ReturnType<typeof createApp>['listen']>
const logs: LogLine[] = []

async function boot() {
  db = await openDb(cfg)
  const app = createApp(cfg, db.pool, (line) => logs.push(line))
  server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
async function shutdown() {
  if (server) await new Promise((r) => server.close(r))
  if (db) await db.close()
}

before(async () => {
  rmSync(path.resolve(here, '..', DATA_DIR), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  cfg = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: TEST_SECRET,
    JWT_EXPIRES_MINUTES: '60',
    EMBEDDED_PG_PORT: '54330',
    EMBEDDED_PG_DIR: DATA_DIR,
    EMBEDDED_PG_PASSWORD: 'test-only-password',
    BCRYPT_ROUNDS: '4',
    FRONTEND_ORIGIN: 'http://localhost:5173',
  })
  await boot()
})
after(async () => {
  await shutdown()
  // Best effort: Windows can hold the database files for a few seconds after
  // the server has stopped (indexer / antivirus). A leftover temp folder is not
  // a test failure — before() removes it at the start of the next run.
  try {
    rmSync(path.resolve(here, '..', DATA_DIR), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  } catch {
    /* cleared by the next run */
  }
})

/** A tiny HTTP client that keeps the session cookie, like a browser tab. */
function client() {
  let cookie = ''
  const call = async (method: string, url: string, body?: unknown, raw?: string) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined || raw !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    })
    const set = res.headers.getSetCookie()
    for (const c of set) cookie = c.split(';')[0].endsWith('=') ? '' : c.split(';')[0]
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: set, headers: res.headers }
  }
  return {
    get: (u: string) => call('GET', u),
    post: (u: string, b?: unknown) => call('POST', u, b),
    patch: (u: string, b?: unknown) => call('PATCH', u, b),
    del: (u: string) => call('DELETE', u),
    raw: (method: string, u: string, raw: string) => call(method, u, undefined, raw),
    get cookie() { return cookie },
    set cookie(v: string) { cookie = v },
  }
}

const alice = { name: 'Alice Tester', email: 'alice@example.test', password: 'correct-horse-battery' }
const bob = { name: 'Bob Tester', email: 'bob@example.test', password: 'another-safe-password' }
const BIKE = { year: 2023, make: 'Yamaha', model: 'MT-07', category: 'Naked', engineCc: 689 }
const BODY = { heightCm: 180, chestCm: 100, waistCm: 86, hipCm: 98 } // needs jacket M, trousers M
const JACKET = { slot: 'jacket', productSlug: 'agv-horizon-leather-jacket', colorName: 'Navy', size: 'M' }
const PANTS = { slot: 'pants', productSlug: 'agv-apex-riding-trouser', colorName: 'Black/Red', size: 'M' }

describe('health and unknown routes', () => {
  test('GET /api/health reports ok', async () => {
    const r = await client().get('/api/health')
    assert.equal(r.status, 200)
    assert.deepEqual(r.body, { status: 'ok' })
  })
  test('unknown route → 404 in the standard error shape', async () => {
    const r = await client().get('/api/nope')
    assert.equal(r.status, 404)
    assert.equal(r.body.error.code, 'NOT_FOUND')
    assert.ok(r.body.requestId)
  })
})

describe('authentication', () => {
  test('register rejects invalid input with per-field messages (400)', async () => {
    const r = await client().post('/api/auth/register', { name: '', email: 'not-an-email', password: 'short' })
    assert.equal(r.status, 400)
    assert.equal(r.body.error.code, 'VALIDATION_FAILED')
    assert.deepEqual(Object.keys(r.body.error.fields).sort(), ['email', 'name', 'password'])
  })

  test('register and login reject unknown fields (400)', async () => {
    const reg = await client().post('/api/auth/register', { name: 'X', email: 'x@example.test', password: 'long-enough-pw', isAdmin: true })
    assert.equal(reg.status, 400)
    const log = await client().post('/api/auth/login', { email: 'x@example.test', password: 'long-enough-pw', remember: true })
    assert.equal(log.status, 400)
  })

  test('register creates the account, signs in, and never returns the password', async () => {
    const c = client()
    const r = await c.post('/api/auth/register', alice)
    assert.equal(r.status, 201)
    assert.equal(r.body.user.email, alice.email)
    assert.equal(JSON.stringify(r.body).includes('password'), false)
    assert.match(r.setCookie[0], /bg_session=.+; .*HttpOnly/i)
    assert.match(r.setCookie[0], /SameSite=Lax/i)
  })

  test('the stored password is a bcrypt hash, not the password', async () => {
    const { rows } = await db.pool.query('SELECT password_hash FROM users WHERE email = $1', [alice.email])
    assert.match(rows[0].password_hash, /^\$2[aby]\$\d\d\$/)
    assert.notEqual(rows[0].password_hash, alice.password)
  })

  test('registering the same e-mail again → 409 (case-insensitive)', async () => {
    const r = await client().post('/api/auth/register', { ...alice, email: 'ALICE@example.test' })
    assert.equal(r.status, 409)
    assert.equal(r.body.error.code, 'CONFLICT')
  })

  test('wrong password and unknown e-mail give the same 401', async () => {
    const a = await client().post('/api/auth/login', { email: alice.email, password: 'wrong-password' })
    const b = await client().post('/api/auth/login', { email: 'nobody@example.test', password: 'wrong-password' })
    assert.equal(a.status, 401)
    assert.equal(b.status, 401)
    assert.deepEqual(a.body.error, b.body.error)
  })

  test('login works and /me returns the signed-in user', async () => {
    const c = client()
    assert.equal((await c.post('/api/auth/login', { email: alice.email, password: alice.password })).status, 200)
    const me = await c.get('/api/auth/me')
    assert.equal(me.status, 200)
    assert.equal(me.body.user.name, alice.name)
  })
})

describe('unauthorized access', () => {
  test('protected routes refuse requests with no session (401)', async () => {
    const c = client()
    for (const [m, u] of [['get', '/api/motorcycles'], ['post', '/api/motorcycles'], ['get', '/api/outfits'], ['post', '/api/outfits'], ['post', '/api/auth/logout']] as const) {
      const r = await c[m](u, {})
      assert.equal(r.status, 401, `${m} ${u}`)
      assert.equal(r.body.error.code, 'UNAUTHENTICATED')
    }
  })

  test('the session check answers a signed-out visitor with 200 and no user', async () => {
    const r = await client().get('/api/auth/me')
    assert.equal(r.status, 200)
    assert.deepEqual(r.body, { user: null })
  })

  test('a forged or tampered token is refused', async () => {
    const c = client()
    c.cookie = `bg_session=${jwt.sign({ tv: 0 }, 'a-different-secret-that-is-not-the-servers', { subject: '00000000-0000-0000-0000-000000000000' })}`
    assert.equal((await c.get('/api/motorcycles')).status, 401)
  })

  test('an expired token is refused', async () => {
    const { rows } = await db.pool.query('SELECT id, token_version FROM users WHERE email = $1', [alice.email])
    const c = client()
    c.cookie = `bg_session=${jwt.sign({ tv: rows[0].token_version }, TEST_SECRET, { subject: rows[0].id, expiresIn: -10 })}`
    assert.equal((await c.get('/api/motorcycles')).status, 401)
  })
})

describe('motorcycles (garage) — CRUD, validation, ownership', () => {
  const a = client()
  const b = client()
  let bikeId = ''

  before(async () => {
    await a.post('/api/auth/login', { email: alice.email, password: alice.password })
    await b.post('/api/auth/register', bob)
  })

  test('CREATE: the first bike is saved and becomes the active one', async () => {
    const r = await a.post('/api/motorcycles', BIKE)
    assert.equal(r.status, 201)
    assert.equal(r.body.motorcycle.model, 'MT-07')
    assert.equal(r.body.motorcycle.isActive, true)
    bikeId = r.body.motorcycle.id
  })

  test('CREATE rejects invalid data (400) and unknown fields', async () => {
    const r = await a.post('/api/motorcycles', { year: 1800, make: 'Y', model: '', category: 'Spaceship' })
    assert.equal(r.status, 400)
    assert.deepEqual(Object.keys(r.body.error.fields).sort(), ['category', 'make', 'model', 'year'])
    const extra = await a.post('/api/motorcycles', { ...BIKE, model: 'XSR', userId: 'someone-else' })
    assert.equal(extra.status, 400)
    // length is counted in characters, the same way the database counts it:
    // one emoji is ONE character, so it is too short for a manufacturer
    const emoji = await a.post('/api/motorcycles', { ...BIKE, make: '\u{1F3CD}' })
    assert.equal(emoji.status, 400)
    assert.equal(emoji.body.error.fields.make, 'Manufacturer looks too short.')
  })

  test('CREATE refuses the same bike twice (409)', async () => {
    const r = await a.post('/api/motorcycles', { ...BIKE, make: 'yamaha' })
    assert.equal(r.status, 409)
  })

  test('READ: list and get return the saved record', async () => {
    const list = await a.get('/api/motorcycles')
    assert.equal(list.status, 200)
    assert.equal(list.body.motorcycles.length, 1)
    const one = await a.get(`/api/motorcycles/${bikeId}`)
    assert.equal(one.body.motorcycle.engineCc, 689)
  })

  test('UPDATE changes the record, and only one bike stays active', async () => {
    const second = await a.post('/api/motorcycles', { year: 2021, make: 'Honda', model: 'CB500X', category: 'Adventure', isActive: true })
    assert.equal(second.status, 201)
    const upd = await a.patch(`/api/motorcycles/${bikeId}`, { model: 'MT-07 Pure', engineCc: null })
    assert.equal(upd.status, 200)
    assert.equal(upd.body.motorcycle.model, 'MT-07 Pure')
    assert.equal(upd.body.motorcycle.engineCc, null)
    const list = (await a.get('/api/motorcycles')).body.motorcycles
    assert.equal(list.filter((m: { isActive: boolean }) => m.isActive).length, 1)
    assert.equal(list.find((m: { isActive: boolean }) => m.isActive).model, 'CB500X')
    // switch the active bike back
    await a.patch(`/api/motorcycles/${bikeId}`, { isActive: true })
    const after2 = (await a.get('/api/motorcycles')).body.motorcycles
    assert.deepEqual(after2.filter((m: { isActive: boolean }) => m.isActive).map((m: { id: string }) => m.id), [bikeId])
  })

  test('UPDATE rejects invalid values and an empty change (400)', async () => {
    assert.equal((await a.patch(`/api/motorcycles/${bikeId}`, { year: 3000 })).status, 400)
    assert.equal((await a.patch(`/api/motorcycles/${bikeId}`, {})).status, 400)
  })

  test("OWNERSHIP: another rider cannot see, change or delete Alice's bike (404)", async () => {
    assert.equal((await b.get('/api/motorcycles')).body.motorcycles.length, 0)
    assert.equal((await b.get(`/api/motorcycles/${bikeId}`)).status, 404)
    assert.equal((await b.patch(`/api/motorcycles/${bikeId}`, { model: 'Hacked' })).status, 404)
    assert.equal((await b.del(`/api/motorcycles/${bikeId}`)).status, 404)
    assert.equal((await a.get(`/api/motorcycles/${bikeId}`)).body.motorcycle.model, 'MT-07 Pure')
  })

  test("OWNERSHIP: trying to activate someone else's bike changes nothing of your own", async () => {
    const mine = await b.post('/api/motorcycles', { year: 2019, make: 'Kawasaki', model: 'Z650', category: 'Naked' })
    assert.equal(mine.body.motorcycle.isActive, true)
    // The handler first clears the caller's active bike, then fails to find the
    // target: the whole transaction must roll back.
    assert.equal((await b.patch(`/api/motorcycles/${bikeId}`, { isActive: true })).status, 404)
    const after = (await b.get('/api/motorcycles')).body.motorcycles
    assert.deepEqual(after.map((m: { isActive: boolean }) => m.isActive), [true])
    assert.equal((await a.get(`/api/motorcycles/${bikeId}`)).body.motorcycle.isActive, true)
  })

  test('deleting the active bike makes another one active', async () => {
    const first = (await b.get('/api/motorcycles')).body.motorcycles[0]
    const second = await b.post('/api/motorcycles', { year: 2022, make: 'Suzuki', model: 'SV650', category: 'Naked' })
    assert.equal(second.body.motorcycle.isActive, false)
    assert.equal((await b.del(`/api/motorcycles/${first.id}`)).status, 204)
    const left = (await b.get('/api/motorcycles')).body.motorcycles
    assert.equal(left.length, 1)
    assert.equal(left[0].model, 'SV650')
    assert.equal(left[0].isActive, true)
  })

  test('two simultaneous "set active" requests never leave two active bikes or a 500', async () => {
    const x = await b.post('/api/motorcycles', { year: 2020, make: 'KTM', model: '390 Duke', category: 'Naked' })
    const y = await b.post('/api/motorcycles', { year: 2018, make: 'Ducati', model: 'Monster 797', category: 'Naked' })
    const results = await Promise.all([x, y, x, y].map((r) => b.patch(`/api/motorcycles/${r.body.motorcycle.id}`, { isActive: true })))
    for (const r of results) assert.ok(r.status === 200 || r.status === 409, `status ${r.status}`)
    const bikes = (await b.get('/api/motorcycles')).body.motorcycles
    assert.equal(bikes.filter((m: { isActive: boolean }) => m.isActive).length, 1)
  })

  test('a malformed id is a 404, not a server error', async () => {
    assert.equal((await a.get('/api/motorcycles/not-a-uuid')).status, 404)
  })

  test('DELETE removes the record', async () => {
    const list = (await a.get('/api/motorcycles')).body.motorcycles
    const other = list.find((m: { id: string }) => m.id !== bikeId)
    assert.equal((await a.del(`/api/motorcycles/${other.id}`)).status, 204)
    assert.equal((await a.get(`/api/motorcycles/${other.id}`)).status, 404)
    assert.equal((await a.del(`/api/motorcycles/${other.id}`)).status, 404)
  })
})

describe('outfits — CRUD with server-side catalog validation and scoring', () => {
  const a = client()
  const b = client()
  let outfitId = ''

  before(async () => {
    await a.post('/api/auth/login', { email: alice.email, password: alice.password })
    await b.post('/api/auth/login', { email: bob.email, password: bob.password })
  })

  test('CREATE scores the outfit on the server', async () => {
    const r = await a.post('/api/outfits', { name: 'Weekend ride', measurements: BODY, items: [JACKET, PANTS] })
    assert.equal(r.status, 201)
    outfitId = r.body.outfit.id
    // both pieces are the size this body needs → a perfect fit score
    assert.equal(r.body.outfit.scores.fit, 100)
    assert.equal(r.body.outfit.items.length, 2)
    assert.deepEqual(r.body.assessment.missing.sort(), ['boots', 'gloves'])
  })

  test('the client cannot supply its own scores (unknown fields are rejected)', async () => {
    const r = await a.post('/api/outfits', { name: 'Cheat', measurements: BODY, items: [JACKET], scores: { overall: 100 } })
    assert.equal(r.status, 400)
  })

  test('CREATE rejects items that do not match the catalog (400)', async () => {
    const cases = [
      [{ ...JACKET, productSlug: 'no-such-product' }, 'items.0.productSlug'],
      [{ ...JACKET, slot: 'boots' }, 'items.0.slot'],
      [{ ...JACKET, colorName: 'Neon Pink' }, 'items.0.colorName'],
      [{ ...JACKET, size: 'XXL' }, 'items.0.size'], // this jacket is stocked XS–L only
    ] as const
    for (const [item, field] of cases) {
      const r = await a.post('/api/outfits', { name: `Bad ${field}`, measurements: BODY, items: [item] })
      assert.equal(r.status, 400, field)
      assert.ok(r.body.error.fields[field], field)
    }
    // boots are sold in EU sizes: a letter size is not a size this product has
    const boots = { slot: 'boots', productSlug: 'tcx-nomad-touring-boot', colorName: 'Grey', size: 'L' }
    const letter = await a.post('/api/outfits', { name: 'Letter boots', measurements: BODY, items: [boots] })
    assert.equal(letter.status, 400)
    assert.match(letter.body.error.fields['items.0.size'], /available: 39/)
    const dup = await a.post('/api/outfits', { name: 'Two jackets', measurements: BODY, items: [JACKET, JACKET] })
    assert.equal(dup.status, 400)
    const bad = await a.post('/api/outfits', { name: 'Tiny', measurements: { ...BODY, heightCm: 20 }, items: [JACKET] })
    assert.equal(bad.status, 400)
  })

  test('boots are stored in their real EU size and scored on the same scale', async () => {
    // 180 cm → the engine wants an L, which is EU 43–44
    const mk = (size: string) => a.post('/api/outfits', { name: `Boots ${size}`, measurements: BODY, items: [{ slot: 'boots', productSlug: 'tcx-nomad-touring-boot', colorName: 'Grey', size }] })
    const right = await mk('43')
    const small = await mk('39')
    assert.equal(right.status, 201)
    assert.equal(right.body.outfit.items[0].size, '43')
    assert.equal(right.body.outfit.scores.fit, 100)
    assert.ok(small.body.outfit.scores.fit < 100)
    for (const r of [right, small]) await a.del(`/api/outfits/${r.body.outfit.id}`)
  })

  test('READ returns the saved outfit with its items', async () => {
    const list = await a.get('/api/outfits')
    assert.equal(list.body.outfits.length, 1)
    const one = await a.get(`/api/outfits/${outfitId}`)
    assert.equal(one.body.outfit.name, 'Weekend ride')
    assert.deepEqual(one.body.outfit.items.map((i: { slot: string }) => i.slot), ['jacket', 'pants'])
  })

  test('UPDATE renames, and changing an item re-computes the score', async () => {
    const renamed = await a.patch(`/api/outfits/${outfitId}`, { name: 'Sunday ride' })
    assert.equal(renamed.body.outfit.name, 'Sunday ride')
    assert.equal(renamed.body.outfit.scores.fit, 100)
    // a jacket two sizes too small must lower the fit score
    const worse = await a.patch(`/api/outfits/${outfitId}`, { items: [{ ...JACKET, size: 'XS' }, PANTS] })
    assert.equal(worse.status, 200)
    assert.ok(worse.body.outfit.scores.fit < 100)
    // new measurements alone also re-score the same items
    const body2 = await a.patch(`/api/outfits/${outfitId}`, { measurements: { ...BODY, chestCm: 84 } })
    assert.notEqual(body2.body.outfit.scores.fit, worse.body.outfit.scores.fit)
  })

  test('two outfits cannot share a name (409)', async () => {
    const r = await a.post('/api/outfits', { name: 'sunday RIDE', measurements: BODY, items: [JACKET] })
    assert.equal(r.status, 409)
  })

  test("OWNERSHIP: another rider cannot see, change or delete Alice's outfit (404)", async () => {
    assert.equal((await b.get('/api/outfits')).body.outfits.length, 0)
    assert.equal((await b.get(`/api/outfits/${outfitId}`)).status, 404)
    assert.equal((await b.patch(`/api/outfits/${outfitId}`, { name: 'Mine now' })).status, 404)
    assert.equal((await b.del(`/api/outfits/${outfitId}`)).status, 404)
  })

  test('UPDATE replaces the whole item list (update from the fitting room, change colour, remove an item) and keeps measurements', async () => {
    const made = await a.post('/api/outfits', { name: 'Edit me', measurements: BODY, items: [JACKET, PANTS] })
    assert.equal(made.status, 201)
    const id = made.body.outfit.id
    // change the jacket's colour and remove the trousers in one replacement
    const edited = await a.patch(`/api/outfits/${id}`, { items: [{ ...JACKET, colorName: 'Black' }] })
    assert.equal(edited.status, 200)
    assert.deepEqual(edited.body.outfit.items, [{ ...JACKET, colorName: 'Black' }])
    assert.deepEqual(edited.body.outfit.measurements, BODY) // measurements untouched when not sent
    // a colour the product does not come in is refused, and nothing changes
    const bad = await a.patch(`/api/outfits/${id}`, { items: [{ ...JACKET, colorName: 'Neon Pink' }, PANTS] })
    assert.equal(bad.status, 400)
    assert.ok(bad.body.error.fields['items.0.colorName'])
    assert.deepEqual((await a.get(`/api/outfits/${id}`)).body.outfit.items, [{ ...JACKET, colorName: 'Black' }])
    // an outfit cannot be emptied
    assert.equal((await a.patch(`/api/outfits/${id}`, { items: [] })).status, 400)
    // name + items + measurements together, in one request
    const both = await a.patch(`/api/outfits/${id}`, { name: 'Edited', items: [JACKET, PANTS], measurements: { ...BODY, chestCm: 92 } })
    assert.equal(both.status, 200)
    assert.equal(both.body.outfit.name, 'Edited')
    assert.equal(both.body.outfit.items.length, 2)
    assert.equal(both.body.outfit.measurements.chestCm, 92)
    assert.equal((await a.del(`/api/outfits/${id}`)).status, 204)
  })

  test('DUPLICATE: the same items and measurements save under a new name', async () => {
    const src = (await a.get(`/api/outfits/${outfitId}`)).body.outfit
    const copy = await a.post('/api/outfits', { name: `${src.name} (copy)`, measurements: src.measurements, items: src.items })
    assert.equal(copy.status, 201)
    assert.notEqual(copy.body.outfit.id, src.id)
    assert.deepEqual(copy.body.outfit.items, src.items)
    assert.deepEqual(copy.body.outfit.measurements, src.measurements)
    assert.deepEqual(copy.body.outfit.scores, src.scores)
    assert.equal((await a.del(`/api/outfits/${copy.body.outfit.id}`)).status, 204)
  })

  test('DELETE removes the outfit and its items', async () => {
    const extra = await a.post('/api/outfits', { name: 'Temporary', measurements: BODY, items: [JACKET] })
    assert.equal((await a.del(`/api/outfits/${extra.body.outfit.id}`)).status, 204)
    const { rows } = await db.pool.query('SELECT 1 FROM outfit_items WHERE outfit_id = $1', [extra.body.outfit.id])
    assert.equal(rows.length, 0)
  })
})

describe('cart — persistent, variant-aware, priced by the server', () => {
  const a = client()
  const b = client()
  const JACKET_PRICE = getProduct('agv-horizon-leather-jacket')!.price
  const PANTS_PRICE = getProduct('agv-apex-riding-trouser')!.price
  const J = { productSlug: 'agv-horizon-leather-jacket', color: 'Navy', size: 'M' }
  const P = { productSlug: 'agv-apex-riding-trouser', color: 'Black/Red', size: 'M' }
  let jacketLine = ''

  before(async () => {
    await a.post('/api/auth/login', { email: alice.email, password: alice.password })
    await b.post('/api/auth/login', { email: bob.email, password: bob.password })
  })

  test('401 without a session, and with a forged token, on every cart endpoint', async () => {
    const anon = client()
    const forged = client()
    forged.cookie = `bg_session=${jwt.sign({ tv: 0 }, 'a-different-secret-that-is-not-the-servers', { subject: '00000000-0000-0000-0000-000000000000' })}`
    const id = '00000000-0000-0000-0000-000000000000'
    for (const c of [anon, forged]) {
      for (const [m, u] of [['get', '/api/cart'], ['post', '/api/cart/items'], ['patch', `/api/cart/items/${id}`], ['del', `/api/cart/items/${id}`], ['post', '/api/cart/outfit'], ['del', '/api/cart']] as const) {
        const r = await c[m](u, {})
        assert.equal(r.status, 401, `${m} ${u}`)
        assert.equal(r.body.error.code, 'UNAUTHENTICATED')
      }
    }
  })

  test('READ: a new cart is empty', async () => {
    const r = await a.get('/api/cart')
    assert.equal(r.status, 200)
    assert.deepEqual(r.body, { items: [], subtotal: 0, currency: 'EGP', itemCount: 0 })
  })

  test('CREATE: a new variant → 201, priced from the catalog', async () => {
    const r = await a.post('/api/cart/items', { ...J, quantity: 2 })
    assert.equal(r.status, 201)
    assert.equal(r.body.created, true)
    jacketLine = r.body.item.id
    assert.deepEqual(
      { ...r.body.item, id: undefined },
      { id: undefined, productSlug: J.productSlug, name: 'AGV Meridian Leather jacket', image: getProduct(J.productSlug)!.image, color: 'Navy', size: 'M', quantity: 2, unitPrice: JACKET_PRICE, lineTotal: 2 * JACKET_PRICE, available: true },
    )
    assert.equal(r.body.cart.subtotal, 2 * JACKET_PRICE)
  })

  test('CREATE: the same variant again → 200 and the quantity goes up (clamped at 99)', async () => {
    const r = await a.post('/api/cart/items', J)
    assert.equal(r.status, 200)
    assert.equal(r.body.created, false)
    assert.equal(r.body.item.id, jacketLine)
    assert.equal(r.body.item.quantity, 3)
    const big = await a.post('/api/cart/items', { ...J, quantity: 99 })
    assert.equal(big.status, 200)
    assert.equal(big.body.item.quantity, 99)
    assert.equal((await a.patch(`/api/cart/items/${jacketLine}`, { quantity: 3 })).body.item.quantity, 3)
  })

  test('CREATE: another size of the same product is a separate line', async () => {
    const r = await a.post('/api/cart/items', { ...J, size: 'L' })
    assert.equal(r.status, 201)
    const cart = (await a.get('/api/cart')).body
    assert.equal(cart.items.length, 2)
    assert.equal(cart.itemCount, 4)
    assert.equal(cart.subtotal, 4 * JACKET_PRICE)
  })

  test('the client cannot send its own price or unknown fields (400)', async () => {
    const r = await a.post('/api/cart/items', { ...J, unitPrice: 1 })
    assert.equal(r.status, 400)
    assert.equal(r.body.error.code, 'VALIDATION_FAILED')
  })

  test('CREATE rejects bad quantities, unknown products, unsold colours and sizes, and a missing size (400)', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ ...J, quantity: 0 }, 'quantity'],
      [{ ...J, quantity: -1 }, 'quantity'],
      [{ ...J, quantity: 1.5 }, 'quantity'],
      [{ ...J, quantity: '2' }, 'quantity'],
      [{ ...J, quantity: 100 }, 'quantity'],
      [{ ...J, productSlug: 'no-such-product' }, 'productSlug'],
      [{ ...J, color: 'Hot Pink' }, 'color'],
      [{ ...J, size: 'XXL' }, 'size'],
      [{ productSlug: J.productSlug, color: 'Navy' }, 'size'],
      [{ productSlug: J.productSlug, size: 'M' }, 'color'],
      [{ color: 'Navy', size: 'M' }, 'productSlug'],
    ]
    for (const [body, field] of cases) {
      const r = await a.post('/api/cart/items', body)
      assert.equal(r.status, 400, JSON.stringify(body))
      assert.equal(r.body.error.code, 'VALIDATION_FAILED')
      assert.ok(r.body.error.fields?.[field], `${JSON.stringify(body)} → field ${field}: ${JSON.stringify(r.body.error)}`)
    }
    assert.equal((await a.get('/api/cart')).body.items.length, 2) // nothing was written
  })

  test('UPDATE: quantity → 200; bad quantities, empty body and a malformed id → 400', async () => {
    const r = await a.patch(`/api/cart/items/${jacketLine}`, { quantity: 5 })
    assert.equal(r.status, 200)
    assert.equal(r.body.item.quantity, 5)
    assert.equal(r.body.item.lineTotal, 5 * JACKET_PRICE)
    for (const q of [0, -3, 2.5, 100, 'many']) assert.equal((await a.patch(`/api/cart/items/${jacketLine}`, { quantity: q })).status, 400, String(q))
    assert.equal((await a.patch(`/api/cart/items/${jacketLine}`, {})).status, 400)
    assert.equal((await a.patch(`/api/cart/items/${jacketLine}`, { size: 'XXL' })).status, 400)
    const bad = await a.patch('/api/cart/items/not-a-uuid', { quantity: 1 })
    assert.equal(bad.status, 400)
    assert.ok(bad.body.error.fields.id)
    assert.equal((await a.del('/api/cart/items/not-a-uuid')).status, 400)
    assert.equal((await a.patch('/api/cart/items/00000000-0000-0000-0000-000000000000', { quantity: 1 })).status, 404)
  })

  test('UPDATE: changing the size to one already in the cart merges the two lines', async () => {
    const lines = (await a.get('/api/cart')).body.items
    const large = lines.find((l: { size: string }) => l.size === 'L')
    const r = await a.patch(`/api/cart/items/${large.id}`, { size: 'M' })
    assert.equal(r.status, 200)
    assert.equal(r.body.merged, true)
    assert.equal(r.body.item.id, jacketLine)
    assert.equal(r.body.item.quantity, 6)
    assert.equal(r.body.cart.items.length, 1)
    // and changing to a variant NOT in the cart just changes the line
    const s = await a.patch(`/api/cart/items/${jacketLine}`, { size: 'S', color: 'Black' })
    assert.equal(s.status, 200)
    assert.equal(s.body.merged, false)
    assert.deepEqual([s.body.item.color, s.body.item.size, s.body.item.quantity], ['Black', 'S', 6])
  })

  test("OWNERSHIP: another rider cannot see, change or delete Alice's cart line (404)", async () => {
    assert.equal((await b.get('/api/cart')).body.items.length, 0)
    const patch = await b.patch(`/api/cart/items/${jacketLine}`, { quantity: 1 })
    assert.equal(patch.status, 404)
    assert.equal(patch.body.error.code, 'NOT_FOUND')
    assert.equal((await b.del(`/api/cart/items/${jacketLine}`)).status, 404)
    const mine = (await a.get('/api/cart')).body.items[0]
    assert.equal(mine.quantity, 6) // unchanged
  })

  test('ADD OUTFIT: every piece in one go; variants already in the cart are skipped, not increased', async () => {
    const jacketNow = { productSlug: J.productSlug, color: 'Black', size: 'S' } // already in the cart (qty 6)
    const r = await a.post('/api/cart/outfit', { items: [jacketNow, P] })
    assert.equal(r.status, 200)
    assert.deepEqual(r.body.added, [{ productSlug: P.productSlug, color: P.color, size: P.size }])
    assert.deepEqual(r.body.skipped, [{ productSlug: J.productSlug, color: 'Black', size: 'S' }])
    assert.equal(r.body.cart.items.find((l: { productSlug: string }) => l.productSlug === J.productSlug).quantity, 6)
    assert.equal(r.body.cart.subtotal, 6 * JACKET_PRICE + PANTS_PRICE)
    // the same outfit again changes nothing
    const again = await a.post('/api/cart/outfit', { items: [jacketNow, P] })
    assert.equal(again.body.added.length, 0)
    assert.equal(again.body.skipped.length, 2)
    assert.equal(again.body.cart.itemCount, 7)
  })

  test('ADD OUTFIT: one invalid piece → 400 and NOTHING is written (all or nothing)', async () => {
    const before = (await a.get('/api/cart')).body
    const fresh = { productSlug: J.productSlug, color: 'Navy', size: 'XS' } // valid, not yet in the cart
    const r = await a.post('/api/cart/outfit', { items: [fresh, { ...P, size: 'XXXL' }] })
    assert.equal(r.status, 400)
    assert.ok(r.body.error.fields['items.1.size'])
    assert.deepEqual((await a.get('/api/cart')).body, before)
    // malformed requests
    assert.equal((await a.post('/api/cart/outfit', {})).status, 400)
    assert.equal((await a.post('/api/cart/outfit', { items: [] })).status, 400)
    assert.equal((await a.post('/api/cart/outfit', { items: [fresh], outfitId: '00000000-0000-0000-0000-000000000000' })).status, 400)
    assert.equal((await a.post('/api/cart/outfit', { outfitId: 'nope' })).status, 400)
  })

  test("ADD OUTFIT from a saved outfit: only the rider's own (404 otherwise)", async () => {
    const saved = await a.post('/api/outfits', { name: 'Cart test', measurements: BODY, items: [{ ...JACKET, size: 'L' }, PANTS] })
    assert.equal(saved.status, 201)
    const theirs = await b.post('/api/cart/outfit', { outfitId: saved.body.outfit.id })
    assert.equal(theirs.status, 404)
    assert.equal((await b.get('/api/cart')).body.items.length, 0)
    const r = await a.post('/api/cart/outfit', { outfitId: saved.body.outfit.id })
    assert.equal(r.status, 200)
    assert.deepEqual(r.body.added, [{ productSlug: J.productSlug, color: 'Navy', size: 'L' }]) // the jacket in L is new
    assert.deepEqual(r.body.skipped.map((s: { productSlug: string }) => s.productSlug), [P.productSlug]) // trousers already there
    assert.equal((await a.del(`/api/outfits/${saved.body.outfit.id}`)).status, 204)
  })

  test('DELETE a line → 204; again → 404; DELETE /api/cart empties only my cart', async () => {
    const lines = (await a.get('/api/cart')).body.items
    const navyL = lines.find((l: { size: string; color: string }) => l.size === 'L' && l.color === 'Navy')
    assert.equal((await a.del(`/api/cart/items/${navyL.id}`)).status, 204)
    assert.equal((await a.del(`/api/cart/items/${navyL.id}`)).status, 404)
    assert.equal((await a.get('/api/cart')).body.items.length, 2)
    assert.equal((await b.post('/api/cart/items', P)).status, 201)
    assert.equal((await b.del('/api/cart')).status, 204)
    assert.equal((await b.get('/api/cart')).body.items.length, 0)
    assert.equal((await a.get('/api/cart')).body.items.length, 2) // Alice's cart untouched
  })

  test('the database enforces the rules too (quantity range, one line per variant, cascade)', async () => {
    const { rows } = await db.pool.query('SELECT id, user_id FROM cart_items LIMIT 1')
    await assert.rejects(db.pool.query('UPDATE cart_items SET quantity = 0 WHERE id = $1', [rows[0].id]), /cart_items_quantity/)
    await assert.rejects(db.pool.query('UPDATE cart_items SET quantity = 100 WHERE id = $1', [rows[0].id]), /cart_items_quantity/)
    await assert.rejects(
      db.pool.query(`INSERT INTO cart_items (user_id, product_slug, color, size, quantity) SELECT user_id, product_slug, color, size, 1 FROM cart_items WHERE id = $1`, [rows[0].id]),
      /cart_items_variant/,
    )
    const temp = client()
    await temp.post('/api/auth/register', { name: 'Temp Cart', email: 'temp-cart@example.test', password: 'temporary-password' })
    await temp.post('/api/cart/items', P)
    await db.pool.query('DELETE FROM users WHERE email = $1', ['temp-cart@example.test'])
    const left = await db.pool.query(`SELECT 1 FROM cart_items c LEFT JOIN users u ON u.id = c.user_id WHERE u.id IS NULL`)
    assert.equal(left.rows.length, 0)
  })
})

describe('errors and logging are safe', () => {
  test('malformed JSON → 400 with no stack trace or internals', async () => {
    const r = await client().raw('POST', '/api/auth/login', '{ this is not json')
    assert.equal(r.status, 400)
    assert.equal(r.body.error.code, 'INVALID_JSON')
    assert.equal(/stack|node_modules|at .*\(/.test(JSON.stringify(r.body)), false)
  })

  test('an oversized body → 413', async () => {
    const r = await client().post('/api/auth/login', { email: 'a@example.test', password: 'x'.repeat(100_000) })
    assert.equal(r.status, 413)
  })

  test('every request was logged, and no password or token was', async () => {
    assert.ok(logs.length > 20)
    // a successful request inside a mounted router logs its FULL path
    assert.ok(logs.some((l) => l.path === '/api/outfits' && l.method === 'POST' && l.status === 201))
    assert.ok(logs.some((l) => l.method === 'GET' && l.status === 200 && /^\/api\/motorcycles\/[0-9a-f-]{36}$/.test(String(l.path))))
    assert.equal(logs.some((l) => l.path === '/'), false)
    const sample = logs.find((l) => l.path === '/api/auth/login')!
    assert.deepEqual(Object.keys(sample).sort(), ['level', 'method', 'ms', 'path', 'requestId', 'status', 'time', 'userId'])
    const all = JSON.stringify(logs)
    for (const secret of [alice.password, bob.password, TEST_SECRET, 'bg_session=']) assert.equal(all.includes(secret), false)
  })

  test('an unexpected failure → generic 500: no message, stack or SQL leaks; full detail only in the server log', async () => {
    const serverLog: LogLine[] = []
    const broken = { query: async () => { throw new Error('connection to 10.0.0.5 failed: SELECT secret_column') } }
    const app = createApp(cfg, broken as never, (l) => serverLog.push(l)).listen(0)
    try {
      const res = await fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/api/health`)
      const body = await res.json() as { error: { code: string; message: string }; requestId: string }
      assert.equal(res.status, 500)
      assert.equal(body.error.code, 'INTERNAL_ERROR')
      assert.equal(/secret_column|10\.0\.0\.5|stack|at .*\(/.test(JSON.stringify(body)), false)
      const logged = serverLog.find((l) => l.msg === 'unhandled error')!
      assert.equal(logged.requestId, body.requestId)
      assert.match(String(logged.error), /secret_column/)
    } finally {
      await new Promise((r) => app.close(r))
    }
  })

  test('a state-changing request from another origin is refused (CSRF)', async () => {
    const c = client()
    await c.post('/api/auth/login', { email: alice.email, password: alice.password })
    const post = (origin: string) => fetch(base + '/api/auth/logout', { method: 'POST', headers: { Cookie: c.cookie, Origin: origin } })
    const foreign = await post('http://localhost:9999')
    assert.equal(foreign.status, 403)
    // …and it did NOT sign the user out
    assert.equal((await c.get('/api/auth/me')).body.user.email, alice.email)
    // reading from another origin is not blocked here (CORS governs reads)
    assert.equal((await fetch(base + '/api/health', { headers: { Origin: 'http://localhost:9999' } })).status, 200)
    // the real frontend origin is accepted
    assert.equal((await post('http://localhost:5173')).status, 204)
  })

  test('responses are never cacheable (they contain account data)', async () => {
    const c = client()
    await c.post('/api/auth/login', { email: alice.email, password: alice.password })
    for (const u of ['/api/auth/me', '/api/motorcycles', '/api/outfits', '/api/health']) {
      const r = await c.get(u)
      assert.equal(r.headers.get('cache-control'), 'no-store', u)
      assert.equal(r.headers.get('etag'), null, u)
    }
  })

  test('CORS allows only the configured frontend origin', async () => {
    const ok = await fetch(base + '/api/health', { headers: { Origin: 'http://localhost:5173' } })
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173')
    assert.equal(ok.headers.get('access-control-allow-credentials'), 'true')
    const other = await fetch(base + '/api/health', { headers: { Origin: 'https://evil.example' } })
    assert.notEqual(other.headers.get('access-control-allow-origin'), 'https://evil.example')
  })
})

describe('rate limiting', () => {
  // The suite runs with the limiter off (NODE_ENV=test); this app has it on.
  let limited: ReturnType<ReturnType<typeof createApp>['listen']>
  let url = ''
  before(() => {
    limited = createApp({ ...cfg, NODE_ENV: 'development' }, db.pool, () => {}).listen(0)
    url = `http://127.0.0.1:${(limited.address() as AddressInfo).port}`
  })
  after(async () => { await new Promise((r) => limited.close(r)) })

  test('the session check is never limited (the site calls it on every page load)', async () => {
    for (let i = 0; i < 40; i++) {
      const r = await fetch(url + '/api/auth/me')
      assert.equal(r.status, 200, `request ${i + 1}`)
    }
  })

  test('repeated login attempts are cut off with 429', async () => {
    const attempt = () => fetch(url + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'nobody@example.test', password: 'guess-guess' }) })
    const statuses: number[] = []
    for (let i = 0; i < 23; i++) statuses.push((await attempt()).status)
    assert.deepEqual(statuses.slice(0, 20), Array(20).fill(401))
    assert.deepEqual(statuses.slice(20), [429, 429, 429])
    const blocked = await attempt()
    assert.equal(((await blocked.json()) as { error: { code: string } }).error.code, 'TOO_MANY_REQUESTS')
  })
})

describe('sessions end properly, and data survives a restart', () => {
  test('logout revokes the token: the old cookie stops working at once', async () => {
    const c = client()
    await c.post('/api/auth/login', { email: bob.email, password: bob.password })
    const stolen = c.cookie
    assert.equal((await c.post('/api/auth/logout')).status, 204)
    assert.equal(c.cookie, '') // cookie cleared in the browser
    const thief = client()
    thief.cookie = stolen
    assert.equal((await thief.get('/api/motorcycles')).status, 401)
    assert.deepEqual((await thief.get('/api/auth/me')).body, { user: null })
  })

  test('records persist across a full server + database restart', async () => {
    await shutdown()
    await boot()
    const c = client()
    assert.equal((await c.post('/api/auth/login', { email: alice.email, password: alice.password })).status, 200)
    const bikes = (await c.get('/api/motorcycles')).body.motorcycles
    assert.equal(bikes.length, 1)
    assert.equal(bikes[0].model, 'MT-07 Pure')
    assert.equal((await c.get('/api/outfits')).body.outfits[0].name, 'Sunday ride')
    // the cart, too: the two lines Alice left in it, with their quantities
    const cart = (await c.get('/api/cart')).body
    assert.deepEqual(cart.items.map((i: { productSlug: string; color: string; size: string; quantity: number }) => [i.productSlug, i.color, i.size, i.quantity]), [
      ['agv-horizon-leather-jacket', 'Black', 'S', 6],
      ['agv-apex-riding-trouser', 'Black/Red', 'M', 1],
    ])
  })
})
