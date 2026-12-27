// What every purpose may reach (launch.ts), pinned: a change to one caller's tools can't quietly break another again
// (the planner loaded every connector whole and stopped; discussions saw none).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reach, reachNote, uses } from './launch.ts'
import { config } from './store.ts'

const set = (c: NonNullable<typeof config.connections>) => {
  config.connections = c
}

test('explain, small and chore reach no connector: they start none at all', () => {
  set({})
  assert.deepEqual(reach({ purpose: 'explain', provider: 'claude', tools: ['Read'], allowed: ['Read'] }), [
    '--tools',
    'Read',
    '--allowedTools',
    'Read',
    '--strict-mcp-config',
  ])
  assert.deepEqual(reach({ purpose: 'small', provider: 'claude', tools: [] }), ['--tools', '', '--strict-mcp-config'])
  assert.deepEqual(reach({ purpose: 'chore', provider: 'claude', allowed: ['Edit'] }), [
    '--allowedTools',
    'Edit',
    '--strict-mcp-config',
  ])
})

test('a discussion or the planner with nothing let in starts no connector', () => {
  set({})
  delete process.env.LINEAR_API_KEY // no tracker key: nothing in for the planner by default
  assert.deepEqual(reach({ purpose: 'discussion', provider: 'claude', allowed: ['Read'] }), [
    '--allowedTools',
    'Read',
    '--strict-mcp-config',
  ])
  assert.deepEqual(reach({ purpose: 'planner', provider: 'claude', tools: [] }), ['--tools', '', '--strict-mcp-config'])
  assert.equal(reachNote('planner'), '')
})

test('with one let in: connectors start, deferred (ToolSearch), and only that one is allowed', () => {
  set({ use: { 'claude.ai Bliro Dev': { discussions: true, planner: true } } })
  const d = reach({ purpose: 'discussion', provider: 'claude', allowed: ['Read'] })
  assert.ok(!d.includes('--strict-mcp-config'))
  assert.deepEqual(d.slice(d.indexOf('--allowedTools'), d.indexOf('--disallowedTools')), [
    '--allowedTools',
    'Read',
    'ToolSearch',
    'mcp__claude_ai_Bliro_Dev',
  ])
  // the planner has no built-in tools of its own: ToolSearch alone, so a deferred tool can be found
  const p = reach({ purpose: 'planner', provider: 'claude', tools: [] })
  assert.deepEqual(p.slice(0, 2), ['--tools', 'ToolSearch'])
  assert.match(reachNote('planner'), /Bliro Dev/)
})

test('the switch before it (talk) still counts for discussions and the planner, never for agents', () => {
  set({ talk: ['claude.ai Bliro Dev'] })
  assert.equal(uses('claude.ai Bliro Dev', 'discussions'), true)
  assert.equal(uses('claude.ai Bliro Dev', 'planner'), true)
  assert.equal(uses('claude.ai Bliro Dev', 'agents'), true) // agents: on by default, whatever talk says
})

test('an agent run: every connection, less the ones off for agents or kept to another workspace', () => {
  set({ scope: { twilio: ['bliroio'] }, use: { 'claude.ai Gmail': { agents: false } } })
  // off means absent: refused by name, and denied so it never starts (its instructions stay out too)
  const denied = (...n: string[]) => JSON.stringify({ deniedMcpServers: n.map((serverName) => ({ serverName })) })
  const own = reach({ purpose: 'agent', provider: 'claude', repo: 'bliroio/bliro' })
  assert.deepEqual(own, ['--disallowedTools', 'mcp__claude_ai_Gmail', '--settings', denied('claude.ai Gmail')])
  const other = reach({ purpose: 'agent', provider: 'claude', repo: 'ylkhayat/elbuffeh' })
  assert.deepEqual(other, [
    '--disallowedTools',
    'mcp__twilio',
    'mcp__claude_ai_Gmail',
    '--settings',
    denied('claude.ai Gmail', 'twilio'),
  ])
  assert.ok(!other.includes('--strict-mcp-config'))
})

test('a discussion in another workspace never gets a connection kept to bliroio', () => {
  set({ scope: { 'claude.ai Bliro Dev': ['bliroio'] }, use: { 'claude.ai Bliro Dev': { discussions: true } } })
  assert.ok(
    reach({ purpose: 'discussion', provider: 'claude', repo: 'ylkhayat/elbuffeh' }).includes('--strict-mcp-config'),
  )
  assert.ok(
    !reach({ purpose: 'discussion', provider: 'claude', repo: 'bliroio/bliro' }).includes('--strict-mcp-config'),
  )
})

test('the planner reads Linear by default when there is a Linear key; turned off, it does not', () => {
  process.env.LINEAR_API_KEY = 'lin_test'
  set({})
  const on = reach({ purpose: 'planner', provider: 'claude', tools: [] })
  assert.ok(on.includes('mcp__linear-key__get_issue') && !on.includes('mcp__linear-key')) // its reads, never all of it
  assert.match(reachNote('planner'), /Never write to Linear/)
  set({ use: { 'linear-key': { planner: false } } })
  assert.ok(reach({ purpose: 'planner', provider: 'claude', tools: [] }).includes('--strict-mcp-config'))
  delete process.env.LINEAR_API_KEY
})

test("a discussion or the planner reads Linear but can't write to it: its changes go through the draft", () => {
  process.env.LINEAR_API_KEY = 'lin_test'
  set({})
  const p = reach({ purpose: 'planner', provider: 'claude', tools: [] }),
    off = p.slice(p.indexOf('--disallowedTools') + 1)
  assert.ok(off.includes('mcp__linear-key__save_issue') && off.includes('mcp__claude_ai_Linear__save_issue'))
  assert.ok(!off.includes('mcp__linear-key__get_issue'))
  delete process.env.LINEAR_API_KEY
})
