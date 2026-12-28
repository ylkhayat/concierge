// The Publish button, drawn once pressed: what it says of leaving it, in the words of the device it is on.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { drawer } from '../dev/drawn.ts'

let kit: Awaited<ReturnType<typeof drawer>>
before(async () => {
  kit = await drawer('src/design/PublishButton.tsx')
})
after(() => kit?.close())

const armed = {
  key: 'k',
  stage: 'armed',
  on: true,
  view: { label: 'Publish', does: 'Push 2 fixes', also: 'and post 3 replies on #107.' },
  read: true,
  held: false,
  el: { current: null },
}
/** Every sentence of the pressed button, on a device that answers `touch` to what asks for a finger. */
const said = (touch: boolean) => {
  const { matchMedia } = globalThis
  const quiet = () => {}
  globalThis.matchMedia = ((q: string) => ({
    matches: touch && /pointer: coarse/.test(q),
    addEventListener: quiet,
    removeEventListener: quiet,
  })) as unknown as typeof matchMedia
  try {
    return kit.draw('PublishButton', { pub: armed, words: 'ask' }).replace(/<[^>]*>/g, '')
  } finally {
    globalThis.matchMedia = matchMedia
  }
}

test('a pressed Publish says how to leave it with what the device has: Esc on a keyboard, a tap elsewhere on a phone', () => {
  const desk = said(false),
    phone = said(true)
  assert.ok(desk.includes('Push 2 fixes and post 3 replies on #107. Press again, or Esc.'), desk)
  assert.ok(desk.includes('Press again to publish. Escape cancels.'), desk)
  assert.ok(phone.includes('Push 2 fixes and post 3 replies on #107. Press again, or tap away.'), phone)
  assert.ok(phone.includes('Press again to publish. A tap elsewhere cancels.'), phone)
  assert.doesNotMatch(phone, /Esc/)
})
