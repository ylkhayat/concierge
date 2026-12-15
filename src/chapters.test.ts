import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HANDOVER, once } from './chapters.ts'
import type { Activity } from './lib.ts'

const at = '2026-11-09T10:00:00Z'
test('the last message shows once: the result stays, its copy goes', () => {
  const feed: Activity[] = [
    { at, kind: 'text', text: 'Earlier.' },
    { at, kind: 'text', text: 'Done: X.\n' },
    { at, kind: 'event', text: 'note' },
    { at, kind: 'result', text: 'Done: X.' },
  ]
  assert.deepEqual(
    once(feed).map((a) => a.kind),
    ['text', 'event', 'result'],
  )
})
test('handovers are told apart from your words', () => {
  assert.equal(
    HANDOVER.exec('Handed over from the agent on #4953 ("Fix it"): do these here, on this PR.\n- a')?.[1],
    '#4953',
  )
  assert.equal(HANDOVER.exec('Handover from ticket AC-12')?.[1], 'ticket AC-12')
  assert.equal(HANDOVER.exec('Please fix the tests.\nHandover from me'), null)
})

test('waiting turns between helper reports fold into the newest one', async () => {
  const { quietWaits } = await import('./chapters.ts')
  const t = (kind: string, text: string) => ({ at: '2026-12-04T00:00:00Z', kind, text }) as never
  const feed = [
    t('text', 'Started six helpers.'),
    t('tool', 'in the background: a'),
    t('text', 'Waiting on 5 agents.'),
    t('tool', 'x'),
    t('text', 'Waiting.'),
    t('tool', 'y'),
    t('text', 'Waiting on 3 agents (#5848).'),
    t('text', 'All done: 27 PRs marked.'),
  ]
  assert.deepEqual(
    (quietWaits(feed) as { text: string }[]).map((a) => a.text),
    [
      'Started six helpers.',
      'in the background: a',
      'x',
      'y',
      'Waiting on 3 agents (#5848).',
      'All done: 27 PRs marked.',
    ],
  )
})

test("an agent's HANDOVER lines split out of its message, each brief to its blank line, the prose kept in order", async () => {
  const { handoverSplit } = await import('./chapters.ts')
  const text =
    'Handing it over.\n\nPR #51: nothing to change\n\nHANDOVER AC-80: Build the data model.\n- Start from develop.\n  - a nested point\n\n**HANDOVER AC-81:** the client side\n\nThat is all.'
  assert.deepEqual(handoverSplit(text), [
    { prose: 'Handing it over.\n\nPR #51: nothing to change' },
    { id: 'AC-80', brief: 'Build the data model.\n- Start from develop.\n  - a nested point' },
    { id: 'AC-81', brief: 'the client side' },
    { prose: 'That is all.' },
  ])
  assert.deepEqual(handoverSplit('no hand-over here'), [{ prose: 'no hand-over here' }])
})

test('worked time leaves out the stretches nothing happened in, and a repeated hand-over shows once', async () => {
  const { workedMs, once } = await import('./chapters.ts')
  const t = (min: number) => new Date(Date.UTC(2026, 10, 24, 0, min)).toISOString()
  // notes days apart are not 324 hours of work
  assert.equal(
    workedMs([
      { at: t(0), kind: 'event' },
      { at: t(60 * 24 * 13), kind: 'event' },
    ]),
    0,
  )
  // a step that ran 40 minutes counts; a note followed 2 minutes later counts; the idle day after does not
  assert.equal(
    workedMs(
      [
        { at: t(0), kind: 'tool' },
        { at: t(40), kind: 'event' },
        { at: t(42), kind: 'event' },
      ],
      Date.parse(t(60 * 24)),
    ),
    42 * 60_000,
  )
  const h = { at: t(0), kind: 'event' as const, text: 'Handed over to #21. Its agent owns the next steps from here' }
  assert.equal(once([h, { ...h }, { ...h, text: 'Handed over to #22.' }, { ...h }]).length, 2)
})
