// Minimal, zero-dependency executor for the Postman v2.1 collection in this
// folder (newman is NOT used). It substitutes {{variables}}, runs each request's
// pre-request and test scripts with a small `pm` shim, and keeps one cookie jar.
// Usage (from this folder, API running):
//   node run-collection.mjs BikErGang.postman_collection.json BikErGang.postman_environment.json "6."
// The third argument skips folders whose name starts with it (folder 6 needs
// demoPassword). Random passwords are generated at runtime and never printed.
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

const [colPath, envPath, skipFolderPrefix] = process.argv.slice(2)
const col = JSON.parse(readFileSync(colPath, 'utf8'))
const env = Object.fromEntries(JSON.parse(readFileSync(envPath, 'utf8')).values.map((v) => [v.key, v.value]))
const colVars = Object.fromEntries(col.variable.map((v) => [v.key, v.value]))
let cookie = null
const secrets = []

const sub = (s) => s.replace(/\{\{(\$?[\w]+)\}\}/g, (_, k) => {
  if (k === '$randomPassword') { const p = randomBytes(10).toString('base64url').slice(0, 15); return p }
  return colVars[k] ?? env[k] ?? ''
})

function expect(actual) {
  const fail = (m) => { throw new Error(m) }
  const api = {
    to: {
      be: {
        oneOf: (arr) => arr.includes(actual) || fail(`${actual} not in ${arr}`),
        a: (t) => typeof actual === t || fail(`not a ${t}`),
        an: (t) => (t === 'array' ? Array.isArray(actual) : typeof actual === t) || fail(`not an ${t}`),
      },
      have: { property: (p) => (actual && p in actual) || fail(`no property ${p}`) },
      eql: (v) => JSON.stringify(actual) === JSON.stringify(v) || fail(`${JSON.stringify(actual)} != ${JSON.stringify(v)}`),
      include: (v) => String(actual).includes(v) || fail(`does not include`),
      not: { include: (v) => !String(actual).includes(v) || fail(`includes forbidden text`) },
    },
  }
  return api
}

let pass = 0, fail = 0
for (const folder of col.item) {
  if (skipFolderPrefix && folder.name.startsWith(skipFolderPrefix)) { console.log(`-- skipped folder: ${folder.name}`); continue }
  for (const it of folder.item) {
    const results = []
    let res, text
    const pm = {
      collectionVariables: { set: (k, v) => { colVars[k] = v; if (/Password/.test(k)) secrets.push(v) }, get: (k) => colVars[k] },
      environment: { set: (k, v) => { env[k] = v }, get: (k) => env[k] },
      variables: { replaceIn: (s) => sub(s) },
      test: (name, fn) => { try { fn(); results.push([true, name]) } catch (e) { results.push([false, `${name}: ${e.message}`]) } },
      expect,
      get response() {
        return { code: res.status, json: () => JSON.parse(text), text: () => text, headers: { get: (h) => (h.toLowerCase() === 'set-cookie' ? res.headers.getSetCookie().join('; ') : res.headers.get(h)) } }
      },
    }
    const run = (listen) => { const ev = it.event?.find((e) => e.listen === listen); if (ev) new Function('pm', ev.script.exec.join('\n'))(pm) }
    run('prerequest')
    const r = it.request
    const headers = Object.fromEntries(r.header.map((h) => [h.key, sub(h.value)]))
    if (cookie) headers.Cookie = cookie
    const url = sub(r.url.raw)
    res = await fetch(url, { method: r.method, headers, body: r.body ? sub(r.body.raw) : undefined })
    text = await res.text()
    for (const c of res.headers.getSetCookie()) if (c.startsWith('bg_session=')) { const v = c.split(';')[0]; cookie = v === 'bg_session=' ? null : v }
    run('test')
    const ok = results.every((x) => x[0])
    ok ? pass++ : fail++
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(res.status).padEnd(3)}  ${folder.name.slice(0, 2)} ${it.name}${ok ? '' : '  <- ' + results.filter((x) => !x[0]).map((x) => x[1]).join('; ')}`)
  }
}
console.log(`\n${pass} requests passed all their tests, ${fail} failed`)
process.exitCode = fail ? 1 : 0
