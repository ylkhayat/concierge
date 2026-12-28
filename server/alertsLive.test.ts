// What the live stream (GET /api/events) pushes to a page that is already open, on the real app with an empty state.
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { after, test } from 'node:test'

const port = await new Promise<number>((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => done(port))
  })
})
process.env.CONCIERGE_PORT = String(port)
// (the PATH stays as test-env.ts made it: stand-ins that refuse come first, so no agent CLI or gh of this machine is found)
process.env.GH_TOKEN = 'none' // (the sync the stream starts can sign in nowhere)

await import('./app/core.ts') // the app's parts, entered the way server/index.ts enters them
const { app } = await import('./app/works.ts')
const { startAlertsFeed } = await import('./app/alertsFeed.ts')
const { startStream } = await import('./app/stream.ts')
const { alertAs } = await import('./alerts.ts')
startAlertsFeed()
startStream()
after(() => setTimeout(() => process.exit(), 50).unref()) // (the app's parts keep timers of their own)

test('an alert raised while a page is open reaches it on its stream', { timeout: 20_000 }, async () => {
  const page = new AbortController()
  const r = await app.request('/api/events', { signal: page.signal })
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader()
  let got = ''
  const until = async (re: RegExp) => {
    while (!re.test(got)) {
      const { done, value } = await reader.read()
      assert.ok(!done, 'the stream ended')
      got += value
    }
  }
  await until(/event: alerts\n/) // what there is as it connects
  assert.doesNotMatch(got, /Raised while open/)
  alertAs(
    { kind: 'system', id: 'live', label: 'Live', title: 'Live' },
    { action: 'signin-broken', tone: 'warn', needs: true, text: 'Raised while open' },
  )
  await until(/Raised while open/)
  await reader.cancel()
})
