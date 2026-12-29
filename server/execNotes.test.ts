// The prompt cache only helps when the start of a run's prompt is the same as an earlier run's, byte for byte: a ticket
// id, a linked agent's state or a time in the system prompt made every run write ~8k tokens again that the run before
// had written. Two runs of the same kind build the same system prompt; only their prompt's tail differs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execNotes, handoverNote } from './run/execRuns.ts'
import { setLinkNote } from './run/orchestrator.ts'

test('two exec runs of the same kind get a byte-identical system prompt; their own context is only in the tail', () => {
  setLinkNote(({ ticketIds }) => `\n\nThis is one piece of work: ${ticketIds?.join(', ')}, its agent WORKING right now`)
  const a = execNotes(
    { ids: ['AI-1667'], plan: { skills: [{ name: 'globex-exec', why: 'a ticket' }], steps: ['read it'] } } as never,
    'exec:a',
  )
  const b = execNotes({ ids: ['WA-1800'], plan: { skills: [], steps: ['other'] } } as never, 'exec:b')
  assert.equal(a.system, b.system)
  for (const id of ['AI-1667', 'WA-1800']) assert.doesNotMatch(a.system, new RegExp(id))
  assert.doesNotMatch(a.system, /WORKING|min ago|globex-exec/)
  assert.match(a.tail, /AI-1667/)
  assert.match(a.tail, /WORKING right now/)
  assert.match(a.tail, /globex-exec/)
  assert.match(b.tail, /WA-1800/)
  assert.notEqual(a.tail, b.tail)
  // a stack run is its own kind: the same for every stack run, and without the single ticket's outcome lines
  const s1 = execNotes({ ids: ['STACK-globex-6064'], role: 'stack' } as never, 'exec:c')
  const s2 = execNotes({ ids: ['STACK-globex-6001'], role: 'stack' } as never, 'exec:d')
  assert.equal(s1.system, s2.system)
  assert.notEqual(s1.system, a.system)
  setLinkNote(() => '')
})

test('the handover rules name no ticket, so they can sit in the system prompt', () => {
  assert.doesNotMatch(handoverNote(), /\$\{|undefined/)
  assert.match(handoverNote(), /HANDOVER <ID>:/)
})
