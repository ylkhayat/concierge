// The Plans list, drawn whole: its one main action.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { drawer } from '../dev/drawn.ts'

let list: Awaited<ReturnType<typeof drawer>>
before(async () => {
  list = await drawer('src/plans/PlanList.tsx')
})
after(() => list.close())

test('the main action is the primary button, and says "New plan"', () => {
  const nothing = () => {}
  const html = list.draw('PlanList', {
    loading: false,
    retry: nothing,
    ideas: [],
    plans: [{ id: 'p1', title: 'Billing', kind: 'project' }],
    onOpen: nothing,
    onNew: nothing,
    basic: false,
  })
  const primary = [...html.matchAll(/<button\b[^>]*class="[^"]*btn-primary[^"]*"[^>]*>(.*?)<\/button>/gs)]
  assert.deepEqual(
    primary.map(([, inside]) => inside.replace(/<[^>]*>/g, '').trim()),
    ['New plan'],
  )
})
