import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import { servePages } from './pages.ts'

const dist = mkdtempSync(join(tmpdir(), 'pages-'))
mkdirSync(join(dist, 'assets'))
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>app</title>')
writeFileSync(join(dist, 'assets/index-NEW.js'), 'export {}')
const app = new Hono()
servePages(app, dist)

test('a file of this build is kept by the browser for good', async () => {
  const r = await app.request('/assets/index-NEW.js')
  assert.equal(r.status, 200)
  assert.match(r.headers.get('cache-control')!, /immutable/)
  assert.equal(await r.text(), 'export {}')
})

test('a file of an older build is a 404 nobody keeps, never the page', async () => {
  const r = await app.request('/assets/Agents-OLD.js')
  assert.equal(r.status, 404)
  assert.equal(r.headers.get('cache-control'), 'no-store')
  assert.doesNotMatch(await r.text(), /doctype/)
})

test('any other address is the page, which reads where it is', async () => {
  for (const at of ['/', '/work/o%2Fr%2312', '/agents']) {
    const r = await app.request(at)
    assert.equal(r.status, 200, at)
    assert.match(await r.text(), /<title>app/)
  }
})
