// The Domain record's routes on the real app (server/app/selfCheck.ts): what a write costs is spent once. Nothing is
// written over a record that is current, and a write that failed keeps its reason until the head changes or it is asked for.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-domain-routes-'))
process.env.CONCIERGE_PORT = '0'
const { state, STATE_DIR } = await import('./store.ts')
state.settings.dailyBudgetUsd = 0 // (today's budget is reached: every write fails before any model)
await import('./app/core.ts')
const { app } = await import('./app/works.ts')
const { startSelfCheck } = await import('./app/selfCheck.ts')
startSelfCheck()
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()) // (startSelfCheck's timer has no end)

const pr = (n: number, headSha: string) => {
  state.prs[`acme/app#${n}`] = { id: `acme/app#${n}`, repo: 'acme/app', number: n, title: 'Exports', headSha } as never
}
const at = (n: number) => `/api/prs/${encodeURIComponent(`acme/app#${n}`)}/domain`
const read = async (n: number) => (await (await app.request(at(n))).json()) as Record<string, unknown>
const write = async (n: number, body: unknown) => {
  const r = await app.request(at(n), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const out = (await r.json()) as Record<string, unknown>
  // (until it is over, however busy the machine is)
  while ((await read(n)).writing) await new Promise((ok) => setTimeout(ok, 20))
  return out
}

test('a write that failed says why, and is not tried again by opening the page', async () => {
  pr(1, 'a')
  const said = console.error
  let tries = 0
  console.error = () => void tries++
  assert.equal((await write(1, { auto: true })).writing, true)
  const got = await read(1)
  assert.equal(got.domain, null)
  assert.match(String(got.failed), /isn't installed|budget is reached/) // (this home has no skills)
  assert.equal((await write(1, { auto: true })).writing, false) // (a reload)
  assert.equal(tries, 1)
  assert.equal((await write(1, {})).writing, true) // the person asks again
  assert.equal(tries, 2)
  pr(1, 'b') // another head: the reason was about the one before
  assert.equal((await read(1)).failed, undefined)
  assert.equal((await write(1, { auto: true })).writing, true)
  console.error = said
})
test('nothing is written over a record of this commit', async () => {
  const dir = join(STATE_DIR, 'domain')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'acme_app_2.json'), JSON.stringify({ headSha: 'a', headline: 'Kept' }))
  pr(2, 'a')
  assert.equal((await write(2, {})).writing, false)
  assert.equal((await read(2)).failed, undefined)
  pr(2, 'b') // (older than the head: asked for, it is written)
  assert.equal((await write(2, { auto: true })).writing, false)
  assert.equal((await write(2, {})).writing, true)
})
test('the read says what a write may cost at most', async () => {
  assert.equal((await read(2)).most, 0.6)
})
