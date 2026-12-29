// A character of several bytes cut by the edge of a chunk is still that character: in a reader, in what one machine takes
// from another, and in every place of the server that reads a stream as words.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { asText, onText } from './chunks.ts'
import { call } from './worker.ts'

const WORDS = 'the feature deploys its units … and waits — مرحبا 👋'
/** The bytes of `s` in pieces of `n`: nearly every character of several bytes is cut by one of them. */
const pieces = (s: string, n: number) => {
  const b = Buffer.from(s)
  return Array.from({ length: Math.ceil(b.length / n) }, (_, i) => b.subarray(i * n, (i + 1) * n))
}

test('a character cut by the edge of a chunk is read whole, whatever the size of the chunks', () => {
  for (const n of [1, 2, 3, 5, 7]) {
    const read = asText()
    assert.equal(pieces(WORDS, n).map(read).join(''), WORDS, `in chunks of ${n}`)
  }
  // (what joining chunk by chunk did: the same bytes, each chunk made a string by itself)
  assert.notEqual(pieces(WORDS, 2).join(''), WORDS)
})

test('two streams read side by side keep each its own cut character', () => {
  const a = new PassThrough(),
    b = new PassThrough()
  let ta = '',
    tb = ''
  onText(a, (t) => (ta += t))
  onText(b, (t) => (tb += t))
  const pa = pieces('one … two', 5),
    pb = pieces('three — four', 7)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i]) a.emit('data', pa[i])
    if (pb[i]) b.emit('data', pb[i])
  }
  assert.equal(ta, 'one … two')
  assert.equal(tb, 'three — four')
})

test('what one machine takes from another is what that machine sent, cut wherever the network cut it', async () => {
  const sent = { entries: [['turns/a/b#1', JSON.stringify({ seen: [WORDS] })]] }
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    // each piece in a packet of its own, so the reader gets them as they are cut
    const ps = pieces(JSON.stringify(sent), 3)
    const next = (i: number) => (i < ps.length ? res.write(ps[i], () => setImmediate(next, i + 1)) : res.end())
    next(0)
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    const { port } = server.address() as AddressInfo
    const got = await call<typeof sent>(`http://127.0.0.1:${port}`, 't', 'POST', '/x/replica-page', {})
    assert.deepEqual(got, sent)
  } finally {
    server.close()
  }
})

test('no part of the server reads a stream as words one chunk at a time', () => {
  // (bytes kept as bytes, or handed on as they came: a body counted and parsed whole, a zip, an agent's stderr copied to
  // a file; one that only notes that something came; the launch's reader, which holds its own decoder)
  const BYTES: Record<string, number> = {
    'server/hooks.ts': 1,
    'server/app/align.ts': 1,
    'server/acp.ts': 1,
    'server/tailscale.ts': 1,
    'server/launches.ts': 1,
    'server/chunks.ts': 2,
  }
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? e.name === 'testdata'
          ? []
          : files(join(dir, e.name))
        : e.name.endsWith('.ts') && !e.name.includes('.test.')
          ? [join(dir, e.name)]
          : [],
    )
  const found: string[] = []
  for (const f of files('server')) {
    const src = readFileSync(f, 'utf8')
    const n = (src.match(/\.on\(\s*'data'/g) ?? []).length
    if (n > (BYTES[f] ?? 0)) found.push(`${f}: ${n} \`.on('data', …)\`${BYTES[f] ? ` (it may have ${BYTES[f]})` : ''}`)
  }
  assert.deepEqual(
    found,
    [],
    `read a stream's words with onText(stream, (text) => …) of server/chunks.ts: a chunk made a string by itself breaks the character its edge cuts.\n${found.join('\n')}`,
  )
})
