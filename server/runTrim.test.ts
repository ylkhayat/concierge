// The start-prompt step applies itself: a kind's runs lose the connectors and skills they never used (runTrim.ts),
// exactly that is recorded, Undo puts back exactly that, and the valve still brings one back when it is asked for.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allowedFor, inferSets, setInference, type RunUse } from './connectorSets.ts'
import { saveConfig, config } from './config.ts'
import { setOwners, skillsOut } from './skillSets.ts'
import { state } from './store.ts'
import { applyTrim, kindOfRun, trimOf, trimWords, undoTrim } from './runTrim.ts'

const KNOWN = ['claude.ai Linear', 'claude.ai Notion', 'claude.ai Figma', 'plugin:sentry:sentry']
const LISTED = ['dataviz', 'pdf', 'used-x', 'anthropic-skills:docx']
// 12 ticket runs (too few for a set of its own, enough to say what it never used): all had every connector, used Linear
const runs = (n: number): RunUse[] =>
  Array.from({ length: n }, (_, i) => ({
    kind: 'exec',
    repo: 'acme/app',
    at: new Date().toISOString(),
    servers: KNOWN,
    tools: {},
    used: { 'claude.ai Linear': 3 },
    skills: i === 0 ? ['used-x'] : [],
    missing: [],
  }))
const setup = (n = 12) => {
  saveConfig({ connections: undefined })
  state.connectorAsks = []
  state.skillAsks = []
  setOwners([])
  const at = new Date().toISOString()
  setInference(inferSets(runs(n), { days: 45, listed: new Map(LISTED.map((x) => [x, at])) }))
}

test('the trim takes out what the kind carried and never used, and nothing else', () => {
  setup()
  // no set yet (12 runs): every connector is in
  assert.equal(allowedFor('exec', undefined, KNOWN), undefined)
  const t = trimOf('exec')!
  assert.deepEqual(t.servers, ['claude.ai Figma', 'claude.ai Notion', 'plugin:sentry:sentry'])
  // a plugin's skills go only with the plugin: never counted as taken out; one the runs loaded stays
  assert.deepEqual(t.skills, ['dataviz', 'pdf'])
  assert.equal(trimWords(t), 'Figma, Notion, Sentry tools · 2 skills')
  // too few runs to say: no trim
  setup(5)
  assert.equal(trimOf('exec'), undefined)
  // a kind with a set already carries only what it used: nothing left to take out
  setup(30)
  assert.deepEqual(trimOf('exec')?.servers, [])
})

test('applied, the runs start without it; Undo puts back exactly what it took', () => {
  setup()
  saveConfig({ connections: { trims: { exec: { servers: ['other:kept'] } } } }) // an earlier trim of another skill's
  const t = trimOf('exec')!
  applyTrim(t)
  assert.deepEqual(allowedFor('exec', undefined, KNOWN), ['claude.ai Linear'])
  assert.deepEqual(skillsOut('exec')?.sort(), ['dataviz', 'pdf'])
  // nothing more to take out once it is applied
  assert.deepEqual(trimOf('exec'), { kind: 'exec', servers: [], skills: [] })
  undoTrim(t)
  assert.deepEqual(config.connections?.trims, { exec: { servers: ['other:kept'] } })
  assert.equal(skillsOut('exec'), undefined)
  undoTrim({ kind: 'exec', servers: ['other:kept'], skills: [] })
  assert.equal(config.connections?.trims, undefined)
})

test('the valve stays: a connector or skill asked for 3+ times this week comes back without a click', () => {
  setup()
  applyTrim(trimOf('exec')!)
  const at = new Date().toISOString()
  state.connectorAsks = Array.from({ length: 3 }, () => ({
    at,
    kind: 'exec' as const,
    repo: 'acme/app',
    service: 'notion',
    how: 'tool' as const,
  }))
  state.skillAsks = Array.from({ length: 3 }, () => ({
    at,
    kind: 'exec' as const,
    repo: 'acme/app',
    skill: 'pdf',
    how: 'tool' as const,
  }))
  assert.deepEqual(allowedFor('exec', 'acme/app', KNOWN), ['claude.ai Linear', 'claude.ai Notion'])
  assert.deepEqual(skillsOut('exec', 'acme/app'), ['dataviz'])
  saveConfig({ connections: undefined })
})

test("a run's kind, from its event", () => {
  assert.equal(kindOfRun({ entity: 'exec', id: 'AC-1' }), 'exec')
  assert.equal(kindOfRun({ entity: 'exec', id: 'STACK-2' }), 'stack')
  assert.equal(kindOfRun({ entity: 'job', id: 'o/r#1', kind: 'review' }), 'review')
  assert.equal(kindOfRun({ entity: 'job', id: 'o/r#1', kind: 'post' }), 'publish')
  assert.equal(kindOfRun({ entity: 'op', id: 'x' }), undefined)
})
