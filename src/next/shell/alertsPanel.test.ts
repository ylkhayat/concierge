// The Alerts panel, drawn whole: what a machine's ask to join shows before you can let it in.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Alert } from '../../../server/alerts.ts'
import { buttonsOf, drawer } from '../../dev/drawn.ts'

let panel: Awaited<ReturnType<typeof drawer>>
before(async () => {
  panel = await drawer('src/next/shell/Alerts.tsx')
})
after(() => panel.close())

const at = '2026-12-01T10:00:00.000Z'
const asks: Alert = {
  key: 'system:join-x1',
  kind: 'system',
  target: 'join-x1',
  label: 'A machine asks to join',
  title: 'mini-server asks to join',
  at,
  updates: [
    {
      at,
      text: 'mini-server asks to join.',
      tone: 'warn',
      needs: true,
      action: 'machine-asks',
      source: { kind: 'machine', name: 'mini-server' },
    },
  ],
}
const waits = { id: 'x1', name: 'mini-server', ip: '100.101.102.104', code: '4821', at }
const nothing = () => {}
const draw = (joins?: object[]) =>
  panel.draw(
    'AlertsPopover',
    { pop: { current: null }, onOpen: nothing, onSettings: nothing, isOpen: () => false },
    { 'live/alerts': [asks], ...(joins && { '/machines/joins': { joins } }) },
  )
const approves = (html: string) => buttonsOf(html).filter((b) => b.startsWith('Approve'))

test('a machine that asks to join: its row says the code to compare, and Approve asks if the codes match', () => {
  const html = draw([waits])
  assert.match(html, /code 4821/)
  // (both labels are laid in the button: the second is what its armed press says)
  assert.deepEqual(approves(html), ['ApproveConfirm: codes match'])
  assert.match(html, /Only if the screen of mini-server shows 4821/)
})

test('no code to compare, no Approve: the ask is not read yet, is over, or is of another machine', () => {
  for (const joins of [undefined, [], [{ ...waits, id: 'x2', code: '9999' }]]) {
    const html = draw(joins)
    assert.match(html, /asks to join/)
    assert.doesNotMatch(html, /9999/)
    assert.deepEqual(approves(html), [])
  }
})
