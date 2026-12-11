#!/usr/bin/env node
// API smoke test — zero dependencies (Node >= 20: global fetch).
//
//   npm run smoke                               # against http://localhost:4000
//   node scripts/api-smoke.mjs http://host:port
//   node scripts/api-smoke.mjs --record out.json   # also save every request/response
//
// Runs the same demo sequence as the Postman collection
// (docs/milestone-2/postman/): auth, CRUD on motorcycles / outfits / cart,
// rejected invalid requests, unauthorized requests, and ownership checks with a
// second account. Prints a PASS/FAIL table and exits 1 if any step fails.
//
// Safety:
//  * It creates TWO throw-away accounts (smoke-<random>@example.test, the
//    reserved .test domain) with passwords generated at runtime. The passwords
//    are never printed and never written anywhere (also not in --record output).
//  * It deletes everything it created (cart lines, outfits, motorcycles) and
//    logs both accounts out, also when a step fails. The API has no
//    "delete account" endpoint, so the two (empty, signed-out) user rows remain.
//  * The session cookie is handled by hand: read from Set-Cookie, sent back in
//    a Cookie header. Its value is never printed or recorded.
//  * It never touches the seeded demo accounts.
import { randomBytes, randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
let recordPath = null
const rest = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--record') recordPath = args[++i]
  else rest.push(args[i])
}
const BASE = (rest[0] ?? process.env.API_BASE_URL ?? 'http://localhost:4000').replace(/\/$/, '')

const tag = randomBytes(4).toString('hex')
const users = {
  A: { name: 'Smoke Rider A', email: `smoke-${tag}-a@example.test`, password: randomBytes(18).toString('base64url'), cookie: null },
  B: { name: 'Smoke Rider B', email: `smoke-${tag}-b@example.test`, password: randomBytes(18).toString('base64url'), cookie: null },
}
const secrets = [users.A.password, users.B.password]

const results = []
const recorded = []
const ids = {}

/** Replace anything secret before it can reach the console or a file. */
function redact(value) {
  let s = typeof value === 'string' ? value : JSON.stringify(value)
  for (const p of secrets) s = s.split(p).join('<redacted>')
  s = s.replace(/bg_session=[^;,\s"]+/g, 'bg_session=<redacted>')
  return typeof value === 'string' ? s : JSON.parse(s)
}

async function call(method, path, { body, as, cookie, headers = {} } = {}) {
  const h = { ...headers }
  if (body !== undefined) h['Content-Type'] = 'application/json'
  const jar = cookie !== undefined ? cookie : as ? users[as].cookie : null
  if (jar) h.Cookie = jar
  const res = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { json = text }
  const setCookie = res.headers.getSetCookie?.() ?? []
  return { status: res.status, json, setCookie }
}

function sessionFrom(setCookie) {
  const c = setCookie.find((x) => x.startsWith('bg_session='))
  if (!c) return undefined
  const value = c.split(';')[0]
  return value === 'bg_session=' ? null : value // cleared cookie → null
}

/**
 * One step: send the request, compare the status (and an optional check on the
 * body), remember the result. `expect` may be one status or a list.
 */
async function step(name, method, path, opts = {}) {
  const expect = [].concat(opts.expect)
  let r
  let ok = false
  let note = ''
  try {
    r = await call(method, path, opts)
    ok = expect.includes(r.status)
    if (ok && opts.check) {
      const why = opts.check(r.json, r)
      if (why) { ok = false; note = why }
    }
    if (!ok && !note) note = r.json?.error?.message ?? ''
    if (opts.as && opts.keepCookie !== false) {
      const s = sessionFrom(r.setCookie)
      if (s !== undefined) users[opts.as].cookie = s
    }
  } catch (err) {
    note = `request failed: ${err.message}`
  }
  results.push({ n: results.length + 1, name, method, path: redactIds(path), expect: expect.join('/'), got: r?.status ?? '-', ok, note: redact(note) })
  if (recordPath) {
    recorded.push(redact({
      step: results.length, name, method, path, as: opts.as ?? null,
      request: opts.body ?? null,
      extraHeaders: opts.headers ?? null,
      sentCookie: opts.cookie !== undefined ? (opts.cookie ? 'bg_session=<…>' : 'none') : opts.as ? 'session of ' + opts.as : 'none',
      status: r?.status ?? null,
      setCookie: r?.setCookie ?? [],
      response: r?.json ?? null,
    }))
  }
  return r
}

const redactIds = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')

const measurements = { heightCm: 180, chestCm: 100, waistCm: 86, hipCm: 98 }
const outfitItems = [
  { slot: 'jacket', productSlug: 'agv-horizon-leather-jacket', colorName: 'Navy', size: 'M' },
  { slot: 'pants', productSlug: 'agv-apex-riding-trouser', colorName: 'Black/Red', size: 'M' },
  { slot: 'boots', productSlug: 'tcx-nomad-touring-boot', colorName: 'Grey', size: '43' },
]
const fieldErr = (field) => (j) => (j?.error?.fields && field in j.error.fields ? '' : `expected a field error on "${field}"`)
const code = (c) => (j) => (j?.error?.code === c ? '' : `expected error code ${c}, got ${j?.error?.code}`)

async function run() {
  // ---------------------------------------------------------------- health + unauthorized
  await step('Health check', 'GET', '/api/health', { expect: 200 })
  await step('Who am I, no cookie -> user null', 'GET', '/api/auth/me', { expect: 200, check: (j) => (j?.user === null ? '' : 'expected user: null') })
  await step('UNAUTHORIZED: cart, no cookie', 'GET', '/api/cart', { expect: 401, check: code('UNAUTHENTICATED') })
  await step('UNAUTHORIZED: outfits, no cookie', 'GET', '/api/outfits', { expect: 401, check: code('UNAUTHENTICATED') })
  await step('UNAUTHORIZED: motorcycles, no cookie', 'GET', '/api/motorcycles', { expect: 401, check: code('UNAUTHENTICATED') })
  await step('UNAUTHORIZED: create outfit, no cookie', 'POST', '/api/outfits', { expect: 401, body: { name: 'x', measurements, items: outfitItems } })
  await step('UNAUTHORIZED: forged session cookie', 'GET', '/api/cart', { expect: 401, cookie: 'bg_session=not-a-real-token' })

  // ---------------------------------------------------------------- auth
  await step('Register: invalid input', 'POST', '/api/auth/register', { expect: 400, body: { name: '', email: 'not-an-email', password: 'short' }, check: fieldErr('email') })
  await step('Register user A', 'POST', '/api/auth/register', { as: 'A', expect: 201, body: { name: users.A.name, email: users.A.email, password: users.A.password }, check: (j) => (j?.user?.email === users.A.email ? '' : 'user not returned') })
  await step('Register user A again -> conflict', 'POST', '/api/auth/register', { expect: 409, body: { name: users.A.name, email: users.A.email, password: users.A.password }, check: code('CONFLICT') })
  await step('Logout user A', 'POST', '/api/auth/logout', { as: 'A', expect: 204 })
  await step('Login A, wrong password', 'POST', '/api/auth/login', { expect: 401, body: { email: users.A.email, password: 'wrong-password-123' } })
  await step('Login user A', 'POST', '/api/auth/login', { as: 'A', expect: 200, body: { email: users.A.email, password: users.A.password } })
  await step('Who am I (A)', 'GET', '/api/auth/me', { as: 'A', expect: 200, check: (j) => (j?.user?.email === users.A.email ? '' : 'wrong user') })

  // ---------------------------------------------------------------- motorcycles
  await step('Motorcycles: list (empty)', 'GET', '/api/motorcycles', { as: 'A', expect: 200, check: (j) => (Array.isArray(j?.motorcycles) ? '' : 'no list') })
  const moto = await step('Motorcycles: create', 'POST', '/api/motorcycles', { as: 'A', expect: 201, body: { year: 2024, make: 'Triumph', model: 'Trident 660', category: 'Naked', engineCc: 660 } })
  ids.moto = moto?.json?.motorcycle?.id
  await step('Motorcycles: create invalid', 'POST', '/api/motorcycles', { as: 'A', expect: 400, body: { year: 1800, make: 'Y', model: '', category: 'Spaceship' }, check: fieldErr('category') })
  await step('Motorcycles: create duplicate', 'POST', '/api/motorcycles', { as: 'A', expect: 409, body: { year: 2024, make: 'triumph', model: 'trident 660', category: 'Naked' } })
  await step('CSRF: create from a foreign Origin', 'POST', '/api/motorcycles', { as: 'A', expect: 403, headers: { Origin: 'http://evil.example' }, body: { year: 2020, make: 'Honda', model: 'CB650R', category: 'Naked' }, check: code('FORBIDDEN') })
  await step('Motorcycles: get one', 'GET', `/api/motorcycles/${ids.moto}`, { as: 'A', expect: 200 })
  await step('Motorcycles: get unknown id', 'GET', `/api/motorcycles/${randomUUID()}`, { as: 'A', expect: 404, check: code('NOT_FOUND') })
  await step('Motorcycles: update', 'PATCH', `/api/motorcycles/${ids.moto}`, { as: 'A', expect: 200, body: { model: 'Trident 660 Special' }, check: (j) => (j?.motorcycle?.model === 'Trident 660 Special' ? '' : 'not updated') })
  await step('Motorcycles: update, empty body', 'PATCH', `/api/motorcycles/${ids.moto}`, { as: 'A', expect: 400, body: {} })

  // ---------------------------------------------------------------- outfits
  const outfit = await step('Outfits: create (server scores it)', 'POST', '/api/outfits', { as: 'A', expect: 201, body: { name: 'Smoke outfit', measurements, items: outfitItems }, check: (j) => (typeof j?.outfit?.scores?.overall === 'number' ? '' : 'no scores') })
  ids.outfit = outfit?.json?.outfit?.id
  await step('Outfits: create, empty name', 'POST', '/api/outfits', { as: 'A', expect: 400, body: { name: '   ', measurements, items: outfitItems }, check: fieldErr('name') })
  await step('Outfits: create, colour not sold', 'POST', '/api/outfits', { as: 'A', expect: 400, body: { name: 'Bad colour', measurements, items: [{ ...outfitItems[0], colorName: 'Hot Pink' }] }, check: fieldErr('items.0.colorName') })
  await step('Outfits: create, size not stocked', 'POST', '/api/outfits', { as: 'A', expect: 400, body: { name: 'Bad size', measurements, items: [{ ...outfitItems[0], size: 'XXL' }] }, check: fieldErr('items.0.size') })
  await step('Outfits: create, unknown product', 'POST', '/api/outfits', { as: 'A', expect: 400, body: { name: 'Bad product', measurements, items: [{ ...outfitItems[0], productSlug: 'no-such-product' }] }, check: fieldErr('items.0.productSlug') })
  await step('Outfits: create, client-supplied scores', 'POST', '/api/outfits', { as: 'A', expect: 400, body: { name: 'Cheat', measurements, items: outfitItems, scores: { overall: 100 } } })
  await step('Outfits: create, duplicate name', 'POST', '/api/outfits', { as: 'A', expect: 409, body: { name: 'smoke OUTFIT', measurements, items: outfitItems } })
  await step('Outfits: list', 'GET', '/api/outfits', { as: 'A', expect: 200, check: (j) => (j?.outfits?.length === 1 ? '' : 'expected 1 outfit') })
  await step('Outfits: get one', 'GET', `/api/outfits/${ids.outfit}`, { as: 'A', expect: 200 })
  await step('Outfits: update colour + size', 'PATCH', `/api/outfits/${ids.outfit}`, { as: 'A', expect: 200, body: { items: [{ ...outfitItems[0], colorName: 'Black', size: 'S' }, outfitItems[1], outfitItems[2]] }, check: (j) => (j?.outfit?.items?.[0]?.size === 'S' ? '' : 'not updated') })
  await step('Outfits: get unknown id', 'GET', `/api/outfits/${randomUUID()}`, { as: 'A', expect: 404 })
  await step('Outfits: get malformed id', 'GET', '/api/outfits/not-a-uuid', { as: 'A', expect: 404 })

  // ---------------------------------------------------------------- cart
  await step('Cart: read (empty)', 'GET', '/api/cart', { as: 'A', expect: 200, check: (j) => (j?.itemCount === 0 ? '' : 'expected empty cart') })
  const line = await step('Cart: add a line', 'POST', '/api/cart/items', { as: 'A', expect: 201, body: { productSlug: 'agv-horizon-leather-jacket', color: 'Navy', size: 'M', quantity: 2 } })
  ids.line = line?.json?.item?.id
  await step('Cart: add same variant -> quantity up', 'POST', '/api/cart/items', { as: 'A', expect: 200, body: { productSlug: 'agv-horizon-leather-jacket', color: 'Navy', size: 'M' }, check: (j) => (j?.item?.quantity === 3 ? '' : 'expected quantity 3') })
  await step('Cart: add, negative quantity', 'POST', '/api/cart/items', { as: 'A', expect: 400, body: { productSlug: 'agv-horizon-leather-jacket', color: 'Navy', size: 'M', quantity: -1 }, check: fieldErr('quantity') })
  await step('Cart: add, unknown product', 'POST', '/api/cart/items', { as: 'A', expect: 400, body: { productSlug: 'no-such-product', color: 'Black', size: 'M' }, check: fieldErr('productSlug') })
  await step('Cart: add, colour not sold', 'POST', '/api/cart/items', { as: 'A', expect: 400, body: { productSlug: 'agv-horizon-leather-jacket', color: 'Hot Pink', size: 'M' }, check: fieldErr('color') })
  await step('Cart: add, size not stocked', 'POST', '/api/cart/items', { as: 'A', expect: 400, body: { productSlug: 'agv-horizon-leather-jacket', color: 'Navy', size: 'XXL' }, check: fieldErr('size') })
  await step('Cart: add, client-supplied price', 'POST', '/api/cart/items', { as: 'A', expect: 400, body: { productSlug: 'agv-horizon-leather-jacket', color: 'Navy', size: 'M', unitPrice: 1 } })
  await step('Cart: update quantity', 'PATCH', `/api/cart/items/${ids.line}`, { as: 'A', expect: 200, body: { quantity: 4 }, check: (j) => (j?.item?.quantity === 4 && j?.item?.lineTotal === j?.item?.unitPrice * 4 ? '' : 'wrong total') })
  await step('Cart: update, quantity 0', 'PATCH', `/api/cart/items/${ids.line}`, { as: 'A', expect: 400, body: { quantity: 0 } })
  await step('Cart: update, malformed id', 'PATCH', '/api/cart/items/not-a-uuid', { as: 'A', expect: 400, body: { quantity: 1 } })
  await step('Cart: add saved outfit', 'POST', '/api/cart/outfit', { as: 'A', expect: 200, body: { outfitId: ids.outfit }, check: (j) => (Array.isArray(j?.added) && Array.isArray(j?.skipped) ? '' : 'no added/skipped') })
  await step('Cart: add outfit, one invalid piece', 'POST', '/api/cart/outfit', { as: 'A', expect: 400, body: { items: [{ productSlug: 'agv-horizon-leather-jacket', color: 'Navy', size: 'XS' }, { productSlug: 'agv-apex-riding-trouser', color: 'Black/Red', size: 'XXXL' }] }, check: fieldErr('items.1.size') })
  await step('Cart: add outfit, neither items nor id', 'POST', '/api/cart/outfit', { as: 'A', expect: 400, body: {} })
  await step('Cart: read (server totals)', 'GET', '/api/cart', { as: 'A', expect: 200, check: (j) => (j?.subtotal === j?.items?.reduce((s, i) => s + (i.lineTotal ?? 0), 0) ? '' : 'subtotal mismatch') })

  // ---------------------------------------------------------------- ownership (second account)
  await step('Register user B', 'POST', '/api/auth/register', { as: 'B', expect: 201, body: { name: users.B.name, email: users.B.email, password: users.B.password } })
  await step("B reads A's outfit -> 404", 'GET', `/api/outfits/${ids.outfit}`, { as: 'B', expect: 404, check: code('NOT_FOUND') })
  await step("B renames A's outfit -> 404", 'PATCH', `/api/outfits/${ids.outfit}`, { as: 'B', expect: 404, body: { name: 'Not mine' } })
  await step("B deletes A's outfit -> 404", 'DELETE', `/api/outfits/${ids.outfit}`, { as: 'B', expect: 404 })
  await step("B reads A's motorcycle -> 404", 'GET', `/api/motorcycles/${ids.moto}`, { as: 'B', expect: 404 })
  await step("B deletes A's motorcycle -> 404", 'DELETE', `/api/motorcycles/${ids.moto}`, { as: 'B', expect: 404 })
  await step("B changes A's cart line -> 404", 'PATCH', `/api/cart/items/${ids.line}`, { as: 'B', expect: 404, body: { quantity: 1 } })
  await step("B deletes A's cart line -> 404", 'DELETE', `/api/cart/items/${ids.line}`, { as: 'B', expect: 404 })
  await step("B adds A's outfit to cart -> 404", 'POST', '/api/cart/outfit', { as: 'B', expect: 404, body: { outfitId: ids.outfit } })
  await step("B's own cart is empty", 'GET', '/api/cart', { as: 'B', expect: 200, check: (j) => (j?.itemCount === 0 ? '' : "B sees items") })
  await step('Logout user B', 'POST', '/api/auth/logout', { as: 'B', expect: 204 })

  // ---------------------------------------------------------------- A still owns everything; delete
  await step("A's outfit unchanged after B's attempts", 'GET', `/api/outfits/${ids.outfit}`, { as: 'A', expect: 200, check: (j) => (j?.outfit?.name === 'Smoke outfit' ? '' : 'outfit changed') })
  await step('Cart: delete a line', 'DELETE', `/api/cart/items/${ids.line}`, { as: 'A', expect: 204 })
  await step('Cart: delete same line again', 'DELETE', `/api/cart/items/${ids.line}`, { as: 'A', expect: 404 })
  await step('Outfits: delete', 'DELETE', `/api/outfits/${ids.outfit}`, { as: 'A', expect: 204 })
  await step('Outfits: delete again', 'DELETE', `/api/outfits/${ids.outfit}`, { as: 'A', expect: 404 })
  await step('Motorcycles: delete', 'DELETE', `/api/motorcycles/${ids.moto}`, { as: 'A', expect: 204 })
  await step('Motorcycles: delete again', 'DELETE', `/api/motorcycles/${ids.moto}`, { as: 'A', expect: 404 })
  await step('Cart: clear', 'DELETE', '/api/cart', { as: 'A', expect: 204 })
  await step('Cart: read (empty again)', 'GET', '/api/cart', { as: 'A', expect: 200, check: (j) => (j?.itemCount === 0 ? '' : 'not empty') })

  // ---------------------------------------------------------------- logout revokes the token
  const revoked = users.A.cookie
  await step('Logout user A', 'POST', '/api/auth/logout', { as: 'A', expect: 204 })
  await step('UNAUTHORIZED: old cookie after logout', 'GET', '/api/cart', { cookie: revoked, expect: 401 })
}

/** Best effort: remove anything a failed run left behind, then sign out. */
async function cleanup() {
  for (const who of ['A', 'B']) {
    const u = users[who]
    if (!u.cookie) continue
    try {
      const o = await call('GET', '/api/outfits', { as: who })
      for (const x of o.json?.outfits ?? []) await call('DELETE', `/api/outfits/${x.id}`, { as: who })
      const m = await call('GET', '/api/motorcycles', { as: who })
      for (const x of m.json?.motorcycles ?? []) await call('DELETE', `/api/motorcycles/${x.id}`, { as: who })
      await call('DELETE', '/api/cart', { as: who })
      await call('POST', '/api/auth/logout', { as: who })
    } catch { /* the API may be down; nothing more to do */ }
  }
}

function printTable() {
  const rows = results.map((r) => [String(r.n), r.ok ? 'PASS' : 'FAIL', `${r.method} ${r.path}`, r.expect, String(r.got), r.name + (r.note ? ` — ${r.note}` : '')])
  const head = ['#', 'Result', 'Request', 'Expect', 'Got', 'Step']
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (i === 5 ? 0 : r[i].length))))
  const line = (cells) => cells.map((c, i) => (i === 5 ? c : c.padEnd(w[i]))).join('  ')
  console.log(line(head))
  console.log(line(w.map((n, i) => (i === 5 ? '----' : '-'.repeat(n)))))
  for (const r of rows) console.log(line(r))
}

const started = new Date()
console.log(`BikErGang API smoke test — ${BASE} — ${started.toISOString()}`)
console.log('Two throw-away accounts (*@example.test), random passwords generated at runtime (not shown).\n')
try {
  await run()
} catch (err) {
  results.push({ n: results.length + 1, name: 'runner error', method: '-', path: '-', expect: '-', got: '-', ok: false, note: redact(String(err?.message ?? err)) })
} finally {
  await cleanup()
}
printTable()
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed} passed, ${failed} failed, ${results.length} steps, ${((Date.now() - started) / 1000).toFixed(1)} s`)
console.log('Cleanup: cart lines, outfits and motorcycles created by this run were deleted; both accounts were signed out.')
if (recordPath) {
  writeFileSync(recordPath, JSON.stringify(recorded, null, 2))
  console.log(`Recorded ${recorded.length} request/response pairs (passwords and cookies redacted) to ${recordPath}`)
}
process.exitCode = failed ? 1 : 0
