import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ask, briefFromCard, discussionsOf, docsOnly, movedSince, reset, takeCards } from './discussions.ts'
import type { IntentCard, UnderstandingCard } from './next.ts'

const U: UnderstandingCard = {
  status: '3 behaviours change, tests cover 2',
  points: [
    { text: 'A result over 500 tokens is sent as several appends.', example: 'a 600-token result is sent as two appends', file: 'server/send.ts', lines: '12-40' },
    { text: 'Each append carries the envelope id, so the reader joins them.', file: 'server/read.ts' },
    { text: 'The retry stops at 3.' },
  ],
  changed: 'The retry now stops at 3.', edges: ['It does not cover streaming.'],
}
const I: IntentCard = {
  status: 'Decided; 1 point open', problem: 'AB-1 asked for results that fit one message.',
  chosen: { label: 'Split on append', why: 'no schema change' }, setAside: [{ label: 'A rewrite', why: 'too large' }],
  watch: ['Latency of the second append.'], sources: ['ticket AB-1', 'the PR description'],
}
// the UI's own reader of a card's bold-labelled parts (src/thread/CardPage.tsx partsOf), so the test reads `long` as the page does
const partsOf = (long: string) => [...long.matchAll(/(?:^|\n)\s*(?:[-*]\s*)?\*\*([^*\n]+?)\*\*:?\s*([\s\S]*?)(?=\n\s*(?:[-*]\s*)?\*\*[^*\n]+\*\*|$)/g)]
  .map((m) => ({ label: m[1].replace(/:$/, '').trim().toLowerCase(), text: m[2].trim() }))
const part = (long: string, name: string) => partsOf(long).find((p) => p.label === name)?.text

test('an agent\'s Understanding card fills what every older reader takes', () => {
  const b = briefFromCard('understanding', U, 'abc1234:', '2026-01-01T00:00:00.000Z')
  assert.equal(b.by, 'agent'); assert.equal(b.card, U); assert.equal(b.version, 'abc1234:'); assert.equal(b.at, '2026-01-01T00:00:00.000Z')
  assert.equal(b.status, '3 behaviours change, tests cover 2')
  assert.equal(b.short, 'A result over 500 tokens is sent as several appends.\nEach append carries the envelope id, so the reader joins them.')
  assert.equal(part(b.long, 'before → after'), U.points[0].text)
  assert.match(part(b.long, 'the path')!, /^1\. A result over 500 tokens is sent as several appends\. \(server\/send\.ts:12-40\) For example: a 600-token result is sent as two appends\n2\. /)
  assert.equal(part(b.long, 'edges'), 'It does not cover streaming.')
  assert.equal(part(b.long, 'since the last version'), 'The retry now stops at 3.')
  assert.equal(part(b.long, 'check this'), undefined) // what to check is the review's findings, not the card's guess
  assert.ok(b.diagram?.kind === 'path')
  assert.deepEqual(b.diagram.steps[0], { label: 'A result over 500 tokens…', file: 'server/send.ts', detail: U.points[0].text })
  assert.deepEqual(b.diagram.steps[2], { label: 'The retry stops at 3', file: '', detail: 'The retry stops at 3.' })
})

test('an agent\'s Intent card fills the fork and the parts', () => {
  const b = briefFromCard('intent', I, 'r1:', '2026-01-01T00:00:00.000Z')
  assert.equal(b.short, 'AB-1 asked for results that fit one message.\nSplit on append: no schema change')
  assert.equal(part(b.long, 'problem'), I.problem)
  assert.equal(part(b.long, 'decision'), 'Split on append: no schema change')
  assert.equal(part(b.long, 'set aside'), 'A rewrite (too large)')
  assert.equal(part(b.long, 'open'), 'Latency of the second append.')
  assert.deepEqual(b.diagram, { kind: 'fork', problem: I.problem, chosen: I.chosen, setAside: I.setAside, open: I.watch })
  // nothing to watch, no approach named: "none" (the page reads it as nothing open), and no fork to draw
  const bare = briefFromCard('intent', { ...I, chosen: { label: '', why: '' }, setAside: [], watch: [], sources: [] }, 'r1:', 'now')
  assert.equal(part(bare.long, 'open'), 'none'); assert.equal(bare.diagram, undefined); assert.equal(bare.short, I.problem)
})

test('a run\'s cards become its target\'s; one it left out stays, and counts for the new version', () => {
  const t = 'pr:o/r#12'
  takeCards(t, { understanding: U, intent: I }, 'abc1234:', '2026-01-01T00:00:00.000Z')
  let d = discussionsOf(t)
  assert.equal(d.understanding.brief?.by, 'agent'); assert.equal(d.understanding.status, U.status); assert.equal(d.understanding.stage, 'open')
  assert.equal(d.intent.summary, d.intent.brief?.short)
  // the next run says nothing of Understanding: it holds for the head the work is at now; Intent is written again
  takeCards(t, { intent: { ...I, status: 'Decided' } }, 'def5678:', '2026-01-02T00:00:00.000Z')
  d = discussionsOf(t)
  assert.equal(d.understanding.brief?.version, 'def5678:'); assert.equal(d.understanding.brief?.at, '2026-01-01T00:00:00.000Z')
  assert.equal(d.intent.brief?.status, 'Decided'); assert.equal(d.intent.brief?.at, '2026-01-02T00:00:00.000Z')
  // Start over keeps an agent's card of the version the work is at, and forgets it for any other
  reset(t, 'intent', 'def5678:'); reset(t, 'understanding', 'zzz')
  d = discussionsOf(t)
  assert.equal(d.intent.brief?.by, 'agent'); assert.equal(d.intent.messages.length, 0)
  assert.equal(d.understanding.brief, undefined)
})

test('a target no agent wrote for is left as it is by a block without cards', () => {
  takeCards('pr:o/r#13', {}, 'abc1234:')
  assert.equal(discussionsOf('pr:o/r#13').intent.brief, undefined)
})

test('what moved since a card was written: a push, or only the comments', () => {
  assert.equal(movedSince('abc1234:2026-01-01', 'def5678:2026-01-01'), 'push')
  assert.equal(movedSince('abc1234:', 'abc1234:2026-01-02T10:00:00.000Z'), 'comments')
  assert.equal(movedSince('run1:2026-01-01', 'run2:2026-01-02'), 'change') // a ticket's run
  assert.equal(movedSince('abc1234:,def5678:', 'abc1234:,fff5678:'), 'change') // a stack: which PR moved isn't said
})

test('a change is documents only when every file is one', () => {
  assert.ok(docsOnly(['docs/adr/0001-envelope.md', 'README.md']))
  assert.ok(!docsOnly(['docs/a.md', 'server/a.ts']))
  assert.ok(!docsOnly([]))
})

test('the blind call leaves an agent\'s card alone: same version, or a newer one an agent is already on', () => {
  const t = 'pr:o/r#14'
  takeCards(t, { understanding: U }, 'abc1234:', '2026-01-01T00:00:00.000Z')
  ask(t, 'understanding', '', { context: 'x', version: 'abc1234:' }) // written for this version: nothing to write
  ask(t, 'understanding', '', { context: 'x', version: 'def5678:', agentRun: true }) // a run is on the new head: its card comes with its answer
  const d = discussionsOf(t).understanding
  assert.ok(!d.busy); assert.equal(d.brief?.by, 'agent'); assert.equal(d.brief?.version, 'abc1234:')
})
