import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { call, remoteAgent, serveWorker, staleSource, termOf, useTerm, TERM_HEADER } from './worker.ts'
import type { AgentProcess } from './providers.ts'

const TOKEN = 't'.repeat(40)
let started = 0
const start = () => {
  started++
  return spawn('sh', ['-c', 'echo hi'], { stdio: ['pipe', 'pipe', 'pipe'] }) as unknown as AgentProcess
}
function worker(knows: number | undefined) {
  const extra = {
    replica: async () => ({ head: 1 }),
    'replica-files': async () => ({ entries: [] }),
    other: async () => ({ ok: 1 }),
  }
  const w = serveWorker({
    port: 0,
    host: '127.0.0.1',
    token: () => TOKEN,
    term: () => knows,
    start,
    status: () => ({ name: 'win', slots: 2, running: 0, freeMb: 9000 }),
    busy: async () => false,
    extra,
  })
  return new Promise<typeof w & { base: string }>((ok) =>
    w.server.on('listening', () => ok({ ...w, base: `http://127.0.0.1:${(w.server.address() as AddressInfo).port}` })),
  )
}
const raw = (base: string, path: string, method: string, term?: string | number, body: unknown = {}) =>
  fetch(base + path, {
    method,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
      ...(term !== undefined && { [TERM_HEADER]: String(term) }),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  })

test("a holder behind the receiver's term is refused with a typed code, for a run and for the replication calls", async () => {
  const w = await worker(5)
  const before = started
  for (const [path, body] of [
    ['/run', { id: 'a', args: [], cwd: '/' }],
    ['/x/replica', { since: 0 }],
    ['/x/replica-files', {}],
  ] as const) {
    const r = await raw(w.base, path, 'POST', 4, body)
    assert.equal(r.status, 412, path)
    const b = (await r.json()) as { code: string; term: number }
    assert.deepEqual([b.code, b.term], ['stale-term', 5])
  }
  assert.equal(started, before, 'nothing started')
  w.server.close()
})

test('the same term, a higher one, and no term at all (an older sender) are taken as before', async () => {
  const w = await worker(5)
  for (const term of [5, 6, undefined])
    assert.equal((await raw(w.base, '/x/replica', 'POST', term)).status, 200, String(term))
  assert.equal(
    (await raw(w.base, '/run', 'POST', undefined, { id: 'old', args: [], cwd: '/' })).status,
    200,
    'an old sender may start a run',
  )
  w.server.close()
})

test('a receiver that knows no term (one without the extension, or an older one) refuses nobody; garbage in the header counts as none', async () => {
  const w = await worker(undefined)
  assert.equal((await raw(w.base, '/x/replica', 'POST', 1)).status, 200)
  w.server.close()
  const x = await worker(5)
  for (const junk of ['abc', '-3', '0', '1e9', ''])
    assert.equal((await raw(x.base, '/x/replica', 'POST', junk)).status, 200, junk)
  x.server.close()
  assert.equal(termOf({ [TERM_HEADER]: ['3', '4'] }), undefined)
})

test("what is not the holder's to ask (status, other extras) is not refused for a stale term", async () => {
  const w = await worker(5)
  assert.equal((await raw(w.base, '/status', 'GET', 1)).status, 200)
  assert.equal((await raw(w.base, '/x/other', 'POST', 1)).status, 200)
  w.server.close()
})

test("call() carries this machine's term, and a receiver that knows nothing of it just answers (an older version)", async () => {
  const seen: (string | string[] | undefined)[] = []
  const old = createServer((req, res) => {
    seen.push(req.headers[TERM_HEADER])
    res.end('{"ok":true}')
  })
  await new Promise<void>((ok) => old.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${(old.address() as AddressInfo).port}`
  try {
    useTerm(() => 7)
    assert.deepEqual(await call(base, TOKEN, 'POST', '/x/replica', {}), { ok: true })
    useTerm(() => undefined)
    await call(base, TOKEN, 'POST', '/x/replica', {})
    assert.deepEqual(seen, ['7', undefined])
  } finally {
    useTerm(() => undefined)
    old.close()
  }
})

test("a stale holder's call fails with the code, and its run never starts", async () => {
  const w = await worker(9)
  const before = started
  try {
    useTerm(() => 8)
    await assert.rejects(
      call(w.base, TOKEN, 'POST', '/x/replica', {}),
      (e: Error & { code?: string }) => e.code === 'stale-term',
    )
    const p = remoteAgent('win', w.base, TOKEN, { provider: 'claude', args: [], cwd: '/' })
    const errs: string[] = []
    p.on('error', (e: Error) => errs.push(e.message))
    await new Promise((ok) => p.on('close', ok))
    assert.match(errs[0], /behind/)
    assert.equal(started, before)
  } finally {
    useTerm(() => undefined)
    w.server.close()
  }
})

test('an answer from a source behind our term is stale; one without a term, or level, is not', () => {
  useTerm(() => 5)
  try {
    assert.deepEqual(
      [staleSource(4), staleSource(5), staleSource(6), staleSource(undefined)],
      [true, false, false, false],
    )
  } finally {
    useTerm(() => undefined)
  }
  assert.equal(staleSource(1), false) // this machine knows no term
})
