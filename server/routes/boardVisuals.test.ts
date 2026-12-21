import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Hono } from 'hono'
import { allocate, drawer, VISUAL_CSP } from '../boardVisuals.ts'
import { boardVisualsRoutes } from './boardVisuals.ts'

const app = new Hono().basePath('/api')
boardVisualsRoutes(app)
const get = (path: string) => app.request(`http://x/api${path}`)

test('GET /visuals/:ref answers a sandboxed document: making, then ready and cached, in either theme', async () => {
  let done!: () => void
  const drawn = new Promise<void>((ok) => (done = ok))
  drawer.draw = async () => {
    await drawn
    return '<p class="v">drawn</p>'
  }
  const ref = 'dddd000000000001'
  const made = allocate(ref, { title: 'A flow' }, 'the answer')
  await new Promise((r) => setTimeout(r, 50))
  const making = await get(`/visuals/${ref}?theme=light`)
  assert.equal(making.status, 200)
  assert.equal(making.headers.get('content-security-policy'), VISUAL_CSP)
  assert.equal(making.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(making.headers.get('cache-control'), 'no-store')
  assert.match(making.headers.get('content-type') ?? '', /^text\/html/)
  assert.match(await making.text(), /state:'making'/)
  done()
  await made
  const ready = await get(`/visuals/${ref}`)
  assert.equal(ready.headers.get('cache-control'), 'private, max-age=3600')
  const doc = await ready.text()
  assert.match(doc, /<p class="v">drawn<\/p>/)
  assert.match(doc, /--bg:oklch\(0\.165/) // dark unless asked
  assert.match(await (await get(`/visuals/${ref}?theme=light`)).text(), /--bg:oklch\(0\.985/)
})

test('GET /visuals/:ref refuses a malformed ref or theme, and an unknown ref is a placeholder', async () => {
  for (const p of [
    '/visuals/ABCDEF012345',
    '/visuals/short',
    `/visuals/${'a'.repeat(41)}`,
    '/visuals/abcdef012345?theme=blue',
  ])
    assert.equal((await get(p)).status, 404, p)
  const unknown = await get('/visuals/eeee000000000000')
  assert.equal(unknown.status, 200)
  assert.equal(unknown.headers.get('cache-control'), 'no-store')
})
