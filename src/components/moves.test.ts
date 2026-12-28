// The directions an agent offers, drawn whole: the words of a step's state, and the look of a direction's own Go.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { drawer } from '../dev/drawn.ts'

let moves: Awaited<ReturnType<typeof drawer>>
before(async () => {
  moves = await drawer('src/components/Moves.tsx')
})
after(() => moves.close())

const publish = {
  title: 'Publish the fixes',
  by: 'concierge',
  steps: [{ id: 's1', act: 'publish', text: 'Publish the held fixes', must: true }],
}
const nothing = () => {}
const draw = (more: object) =>
  moves.draw('Moves', {
    ds: [publish],
    onOpen: nothing,
    on: () => true,
    onToggle: nothing,
    picks: {},
    onPick: nothing,
    ...more,
  })

test('a step that was called off is "stopped"', () => {
  const step = { i: 0, act: 'publish', text: publish.steps[0].text, state: 'cancelled' }
  const go = { id: 'g1', dir: publish.title, at: '2026-12-01T10:00:00.000Z', steps: [step], results: [] }
  const html = draw({ track: { go, live: true } })
  assert.match(html, /stopped/)
  assert.doesNotMatch(html, /cancelled/)
})

test("the Go that publishes is the kit's primary button, with no colour put over it", () => {
  const html = draw({ press: { go: nothing } })
  assert.match(html, /<button[^>]*btn-primary/)
  assert.doesNotMatch(html, /!bg-/)
})
