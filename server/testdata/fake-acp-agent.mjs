// A FAKE ACP agent for tests: JSON-RPC over stdio, no model, no network. The scenario comes from FAKE_SCENARIO and
// every message it receives (and each permission answer) is appended to FAKE_LOG as one JSON line.
//   full    chunks, a shell tool call that asks permission, its result, a plan, usage, a closing chunk
//   push    like full, but the tool is `git push origin main` (policy must refuse it)
//   write   asks to edit a file outside the folder (policy must refuse it)
//   hang    one chunk, then waits for session/cancel and answers stopReason "cancelled"
//   crash   one chunk, then the process dies
//   early   dies as soon as it is asked to initialize
//   noload  advertises no loadSession
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const scenario = process.env.FAKE_SCENARIO ?? 'full'
const log = (o) => process.env.FAKE_LOG && appendFileSync(process.env.FAKE_LOG, JSON.stringify(o) + '\n')
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
const note = (sessionId, update) => send({ method: 'session/update', params: { sessionId, update } })
const chunk = (sessionId, text, kind = 'agent_message_chunk') =>
  note(sessionId, { sessionUpdate: kind, content: { type: 'text', text } })
let nextId = 100
const pending = new Map()
const ask = (method, params) =>
  new Promise((res) => {
    const id = nextId++
    pending.set(id, res)
    send({ id, method, params })
  })
let cancelled
const waitCancel = new Promise((r) => (cancelled = r))

async function prompt(id, p) {
  const s = p.sessionId
  chunk(s, 'Hel')
  chunk(s, 'lo ')
  if (scenario === 'crash') {
    chunk(s, 'wor')
    setTimeout(() => process.exit(3), 20)
    return
  }
  if (scenario === 'hang') {
    chunk(s, 'working')
    await waitCancel
    return send({ id, result: { stopReason: 'cancelled' } })
  }
  const tool =
    scenario === 'push'
      ? { kind: 'execute', title: 'git push origin main', rawInput: { command: 'git push origin main' } }
      : scenario === 'write'
        ? { kind: 'edit', title: 'Edit /etc/hosts', rawInput: {}, locations: [{ path: '/etc/hosts' }] }
        : { kind: 'execute', title: 'ls -la', rawInput: { command: 'ls -la' } }
  note(s, { sessionUpdate: 'tool_call', toolCallId: 'tc1', status: 'pending', ...tool })
  const r = await ask('session/request_permission', {
    sessionId: s,
    toolCall: { toolCallId: 'tc1', ...tool },
    options: [
      { optionId: 'always', name: 'Always', kind: 'allow_always' },
      { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'no', name: 'Reject', kind: 'reject_once' },
    ],
  })
  log({ permission: r.outcome })
  if (r.outcome?.optionId === 'once') {
    note(s, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tc1',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'a.txt b.txt' } }],
    })
  } else {
    note(s, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tc1',
      status: 'failed',
      content: [{ type: 'content', content: { type: 'text', text: 'rejected' } }],
    })
  }
  note(s, {
    sessionUpdate: 'plan',
    entries: [
      { content: 'look', priority: 'high', status: 'completed' },
      { content: 'fix', priority: 'medium', status: 'in_progress' },
    ],
  })
  note(s, { sessionUpdate: 'usage_update', used: 1234, size: 100000 })
  chunk(s, r.outcome?.optionId === 'once' ? 'Done {"ok":true}' : 'Blocked')
  send({
    id,
    result: {
      stopReason: 'end_turn',
      usage: { inputTokens: 1000, outputTokens: 50, cachedReadTokens: 400, totalTokens: 1050 },
    },
  })
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method) log({ method: m.method, params: m.params })
  if (!m.method && pending.has(m.id)) return pending.get(m.id)(m.result ?? {})
  switch (m.method) {
    case 'initialize':
      if (scenario === 'early') process.exit(4)
      return send({
        id: m.id,
        result: {
          protocolVersion: 1,
          agentCapabilities: { loadSession: scenario !== 'noload' },
          agentInfo: { name: 'fake', version: '0' },
          authMethods: [],
        },
      })
    case 'session/new':
      return send({ id: m.id, result: { sessionId: 'sess-1' } })
    case 'session/load':
      chunk(m.params.sessionId, 'OLD HISTORY', 'user_message_chunk')
      chunk(m.params.sessionId, 'OLD ANSWER')
      return send({ id: m.id, result: {} })
    case 'session/prompt':
      return void prompt(m.id, m.params)
    case 'session/cancel':
      return cancelled()
  }
})
